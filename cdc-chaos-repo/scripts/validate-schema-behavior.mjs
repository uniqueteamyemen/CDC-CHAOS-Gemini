import fs from 'node:fs';
import path from 'node:path';
import {
  validateAsOfRecord,
  evaluateReserveAndReadiness,
} from '../src/stage3/stage3_gate_engine.mjs';

function resolvePath(obj, dotPath) {
  if (obj && typeof obj === 'object') {
    if (dotPath in obj) return obj[dotPath];
    if (obj.time && typeof obj.time === 'object' && dotPath in obj.time) {
      return obj.time[dotPath];
    }
  }
  const parts = dotPath.split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function checkTemporalInvariant(inv, data) {
  const condMatch = inv.match(/^if\s+(.+?)\s+then\s+(.+)$/);
  if (condMatch) {
    const [, condExpr, thenExpr] = condMatch;
    const neNull = condExpr.match(/^(\S+)\s*!=\s*null$/);
    if (neNull) {
      const val = resolvePath(data, neNull[1]);
      if (val === null || val === undefined) return {ok: true};
    }
    const clauses = thenExpr.split(/\s+and\s+/);
    for (const c of clauses) {
      const r = checkTemporalInvariant(c, data);
      if (!r.ok) return r;
    }
    return {ok: true};
  }

  const m = inv.match(/^\s*(\S+)\s*(<=|>=|<|>)\s*(\S+)\s*$/);
  if (!m) return {ok: true};
  const [, left, op, right] = m;
  const lv = resolvePath(data, left);
  const rv = resolvePath(data, right);
  if (lv == null || rv == null) return {ok: true};
  const l = new Date(lv).getTime();
  const r = new Date(rv).getTime();
  if (Number.isNaN(l) || Number.isNaN(r)) return {ok: true};
  const ok =
    (op === '<=' && l <= r) ||
    (op === '>=' && l >= r) ||
    (op === '<' && l < r) ||
    (op === '>' && l > r);
  if (!ok) {
    return {
      ok: false,
      message: `temporal invariant failed: ${inv} (${left}=${lv}, ${right}=${rv})`,
    };
  }
  return {ok: true};
}

let ajv = null;
try {
  const {default: Ajv2020} = await import('ajv/dist/2020.js');
  const {default: addFormats} = await import('ajv-formats');
  ajv = new Ajv2020({allErrors: true, strict: false});
  addFormats(ajv);
  ajv.addKeyword({
    keyword: 'x-temporal-invariants',
    type: 'object',
    schemaType: 'array',
    validate: function validateInvariants(invariants, data) {
      for (const inv of invariants) {
        const res = checkTemporalInvariant(inv, data);
        if (!res.ok) {
          validateInvariants.errors = [{message: res.message}];
          return false;
        }
      }
      return true;
    },
  });
} catch (err) {
  if (process.env.CI === 'true' || process.env.REQUIRE_AJV === '1') {
    console.error('❌ Ajv2020 مطلوب في بيئة CI لكنه غير مثبت:', err.message);
    process.exit(1);
  }
  console.warn('ℹ️ ajv غير مثبت محلياً — سيتم الاعتماد على محرك Stage 3 وفحص القيود المدمج.');
}

const asOfSchemaPath = 'data/registry/as_of_record.schema.json';
const contractsSchemaPath = 'data/registry/stage3_contracts.schema.json';

if (!fs.existsSync(asOfSchemaPath) || !fs.existsSync(contractsSchemaPath)) {
  console.error('❌ ملفات المخططات في data/registry/ مفقودة.');
  process.exit(1);
}

const asOfSchemaRaw = JSON.parse(fs.readFileSync(asOfSchemaPath, 'utf8'));
const contractsSchemaRaw = JSON.parse(fs.readFileSync(contractsSchemaPath, 'utf8'));

let validateAsOfAjv = null;
let validateCanonicalAjv = null;
let validateReserveAjv = null;

if (ajv) {
  const baseUri = 'https://cdc-chaos.local/schemas/';
  const asOfSchema = {
    ...asOfSchemaRaw,
    $id: `${baseUri}as_of_record.schema.json`,
  };
  const contractsSchema = {
    ...contractsSchemaRaw,
    $id: `${baseUri}stage3_contracts.schema.json`,
  };
  ajv.addSchema(asOfSchema);
  ajv.addSchema(contractsSchema);
  validateAsOfAjv = ajv.getSchema(`${baseUri}as_of_record.schema.json`);
  validateCanonicalAjv = ajv.getSchema(
    `${baseUri}stage3_contracts.schema.json#/$defs/CanonicalOutput`,
  );
  validateReserveAjv = ajv.getSchema(
    `${baseUri}stage3_contracts.schema.json#/$defs/ReserveObservation`,
  );
  if (!validateAsOfAjv || !validateCanonicalAjv || !validateReserveAjv) {
    console.error('❌ تعذر تجميع تعريفات Schema في Ajv2020.');
    process.exit(1);
  }
}

const asOfCases = [
  ['data/registry/fixtures/as_of_accept_min.json', 'accept'],
  ['data/registry/fixtures/as_of_reject_imputed.json', 'reject'],
  ['data/registry/fixtures/as_of_reject_future.json', 'reject'],
  ['data/registry/fixtures/as_of_reject_missing_timestamp.json', 'reject'],
];

const contractCases = [
  ['data/registry/fixtures/contracts_accept_min.json', 'accept'],
  ['data/registry/fixtures/contracts_reject_imputed_reserve.json', 'reject'],
];

let failed = 0;

for (const [fixturePath, expected] of asOfCases) {
  if (!fs.existsSync(fixturePath)) {
    console.error(`❌ fixture مفقود: ${fixturePath}`);
    failed++;
    continue;
  }
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const engineRes = validateAsOfRecord(fixture);
  const ajvOk = validateAsOfAjv ? validateAsOfAjv(fixture) : engineRes.passed;
  const actual = engineRes.passed && ajvOk ? 'accept' : 'reject';

  if (actual !== expected) {
    console.error(`❌ ${fixturePath}: متوقع ${expected}, حصلنا على ${actual}`);
    if (validateAsOfAjv?.errors) {
      console.error('   ajv errors:', JSON.stringify(validateAsOfAjv.errors));
    }
    if (!engineRes.passed) {
      console.error('   engine errors:', JSON.stringify(engineRes.errors));
    }
    failed++;
  } else {
    console.log(`✅ ${path.basename(fixturePath)}: ${actual}`);
  }
}

for (const [fixturePath, expected] of contractCases) {
  if (!fs.existsSync(fixturePath)) {
    console.error(`❌ fixture مفقود: ${fixturePath}`);
    failed++;
    continue;
  }
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const canonAjvOk = validateCanonicalAjv
    ? validateCanonicalAjv(fixture.canonical_output)
    : Boolean(fixture.canonical_output);
  const reserveAjvOk = validateReserveAjv
    ? validateReserveAjv(fixture.reserve_observation)
    : Boolean(fixture.reserve_observation);
  const reserveEngineRes = evaluateReserveAndReadiness(fixture.reserve_observation, 0.5);
  const actual =
    canonAjvOk && reserveAjvOk && reserveEngineRes.passed ? 'accept' : 'reject';

  if (actual !== expected) {
    console.error(`❌ ${fixturePath}: متوقع ${expected}, حصلنا على ${actual}`);
    if (validateCanonicalAjv?.errors) {
      console.error('   canonical errors:', JSON.stringify(validateCanonicalAjv.errors));
    }
    if (validateReserveAjv?.errors) {
      console.error('   reserve ajv errors:', JSON.stringify(validateReserveAjv.errors));
    }
    if (!reserveEngineRes.passed) {
      console.error('   reserve engine errors:', JSON.stringify(reserveEngineRes.errors));
    }
    failed++;
  } else {
    console.log(`✅ ${path.basename(fixturePath)}: ${actual}`);
  }
}

const totalCases = asOfCases.length + contractCases.length;
if (failed > 0) {
  console.error(`\n❌ ${failed} من ${totalCases} فشلت في الفحص السلوكي (D2)`);
  process.exit(1);
}
console.log(`\n✅ ${totalCases} حالة سلوكية اجتازت (D2)`);
