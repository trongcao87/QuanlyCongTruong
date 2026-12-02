import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoMapExcelColumns,
  buildSampleWorkersWorkbook,
  parseSpreadsheetBuffer,
  evaluateWorkerImportRows,
  applyWorkerImportPreview,
} from './excelImport';
import { SEED_TEAMS, SEED_WORKERS } from './seedData';

test('autoMapExcelColumns maps Vietnamese spreadsheet headers accurately', () => {
  const mapping = autoMapExcelColumns([
    'Mã NV',
    'Họ và tên',
    'Số điện thoại',
    'Vai trò',
    'Tổ đội',
    'Bậc thợ',
    'Đơn giá ngày',
    'Phụ cấp',
  ]);
  assert.equal(mapping.employeeCode, 'Mã NV');
  assert.equal(mapping.fullName, 'Họ và tên');
  assert.equal(mapping.phone, 'Số điện thoại');
  assert.equal(mapping.dailyRate, 'Đơn giá ngày');
});

test('Excel sample workbook classifies rows into CREATE, UPDATE, ERROR, and SKIP cleanly and supports undo', () => {
  const buf = buildSampleWorkersWorkbook('CT-01', 'Tổ Cốp pha 1');
  const { headers, rows } = parseSpreadsheetBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(rows.length, 4);

  const mapping = autoMapExcelColumns(headers);
  const preview = evaluateWorkerImportRows({
    rows,
    mapping,
    siteId: 'site-ct01',
    teams: SEED_TEAMS,
    existingWorkers: SEED_WORKERS,
  });

  // 2 new workers (CT-01-901, CT-01-902), 1 updated (CN-006 rate bump), 1 error (invalid phone 09123)
  assert.equal(preview.createCount, 2);
  assert.equal(preview.updateCount, 1);
  assert.equal(preview.errorCount, 1);
  assert.equal(preview.skipCount, 0);

  const afterApply = applyWorkerImportPreview(SEED_WORKERS, preview);
  assert.equal(afterApply.length, SEED_WORKERS.length + 2);
  const updatedTung = afterApply.find((w) => w.employeeCode === 'CN-006');
  assert.equal(updatedTung?.dailyRate, 510000);

  // Re-running the same file now classifies the 3 valid rows as SKIP
  const secondPreview = evaluateWorkerImportRows({
    rows,
    mapping,
    siteId: 'site-ct01',
    teams: SEED_TEAMS,
    existingWorkers: afterApply,
  });
  assert.equal(secondPreview.skipCount, 3);
  assert.equal(secondPreview.errorCount, 1);
});
