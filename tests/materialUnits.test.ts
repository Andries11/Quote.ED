// Ticket #387 (owner: "the material units, like each, meter, pair etc."; production units are left as they are).
// Owner decision (reading to be confirmed in the PR): ONE master list of material units, managed in Settings next to the production units.
//   M1  a fresh database offers each, meter and pair
//   M2  add: trims; refuses empty, longer than 30 characters, and a name already in the list (any capital letters)
//   M3  rename: refuses a name already in the list; materials (active or not) follow the new name
//   M4  remove: refused while a material uses the unit (message names how many); allowed when none does
//   M5  the production unit list is untouched by all of this
//   M6  migration 12 keeps every row, adds each, meter, pair and every unit a material already uses (once, capitals ignored)
//   M7  the screen may call the unit service (allowlist and argument rules)
import { describe, it, expect } from 'vitest';
import { Database } from '../src/infra/Database';
import { MIGRATIONS } from '../src/infra/migrations';
import { ARG_RULES } from '../src/main/ipcArgs';
import { IPC_ALLOWLIST } from '../src/main/ipcAllowlist';
import { databaseAtVersion, dumpAll, lostData } from './migrationHarness';
import { memoryApp } from './helpers';

const names = (app: ReturnType<typeof memoryApp>) => app.materialUnitService.list().map(u => u.name);
const material = (unit: string, name = 'Hide') => ({ name, description: '', unitOfMeasure: unit, currentUnitCost: '10.00' });

describe('M1 the starting list', () => {
  it('offers each, meter and pair', () => { expect(names(memoryApp())).toEqual(['each', 'meter', 'pair']); });
});

describe('M2 adding a unit', () => {
  it('trims the name and keeps it', () => { const app = memoryApp(); app.materialUnitService.add('  sq ft '); expect(names(app)).toContain('sq ft'); });
  it.each([['empty', '   ', /required/i], ['too long', 'x'.repeat(31), /30 characters/], ['already there', 'METER', /already/i]])('refuses %s', (_n, value, msg) => {
    const app = memoryApp(); expect(() => app.materialUnitService.add(value)).toThrow(msg);
  });
});

describe('M3 renaming a unit', () => {
  it('refuses a name that is already in the list', () => {
    const app = memoryApp(); const id = app.materialUnitService.list()[0].id;
    expect(() => app.materialUnitService.rename(id, 'Pair')).toThrow(/already/i);
  });
  it('moves active and deactivated materials to the new name; other materials are unchanged', () => {
    const app = memoryApp();
    const a = app.materialService.create(material('meter', 'Thread')); const b = app.materialService.create(material('meter', 'Cord')); const c = app.materialService.create(material('pair', 'Buckle'));
    app.materialService.deactivate(b.id);
    app.materialUnitService.rename(app.materialUnitService.list().find(u => u.name === 'meter')!.id, 'metre');
    expect(app.materialService.get(a.id).unitOfMeasure).toBe('metre');
    expect(app.materialService.get(b.id).unitOfMeasure).toBe('metre');
    expect(app.materialService.get(c.id).unitOfMeasure).toBe('pair');
    expect(names(app)).toEqual(['each', 'metre', 'pair']);
  });
});

describe('M4 removing a unit', () => {
  it('is refused while a material uses it, naming how many (capitals ignored)', () => {
    const app = memoryApp(); app.materialService.create(material('Pair', 'A')); app.materialService.create(material('pair', 'B'));
    const id = app.materialUnitService.list().find(u => u.name === 'pair')!.id;
    expect(() => app.materialUnitService.remove(id)).toThrow(/2 materials/);
  });
  it('is allowed when no material uses it', () => {
    const app = memoryApp(); app.materialService.create(material('each'));
    app.materialUnitService.remove(app.materialUnitService.list().find(u => u.name === 'pair')!.id);
    expect(names(app)).toEqual(['each', 'meter']);
  });
});

describe('M5 production units are left alone', () => {
  it('still offers days, weeks and months after material units change', () => {
    const app = memoryApp(); app.materialUnitService.add('roll'); app.materialUnitService.remove(app.materialUnitService.list()[0].id);
    expect(app.productionUnitService.list().map(u => u.name)).toEqual(['days', 'weeks', 'months']);
  });
});

describe('M6 migration 12', () => {
  it('keeps every row and adds each, meter, pair and the units materials already use, once', () => {
    const { file } = databaseAtVersion(11);
    const old = new Database(file, undefined, MIGRATIONS.filter(m => m.version <= 11)); old.open();
    const ins = old.raw.prepare("INSERT INTO material (name, unitOfMeasure, currentUnitCost) VALUES (?, ?, '5.00')");
    ins.run('Hide', 'sq ft'); ins.run('Thread', 'Meter'); ins.run('Dye', '  litre '); ins.run('Misc', 'unit'); ins.run('Blank', '');
    const before = dumpAll(old); old.close();
    const now = new Database(file); now.open();
    expect(lostData(before, dumpAll(now))).toEqual([]);
    const list = (now.raw.prepare('SELECT name FROM material_unit ORDER BY id').all() as { name: string }[]).map(r => r.name);
    expect(list).toEqual(['each', 'meter', 'pair', 'litre', 'sq ft', 'unit']);   // 'Meter' is 'meter'; blanks skipped; extras in alphabetical order
    now.close();
  });
});

describe('M7 the screen may call the service', () => {
  it('lists the four methods with their argument rules', () => {
    expect(IPC_ALLOWLIST.MaterialUnitService).toEqual(['list', 'add', 'rename', 'remove']);
    expect(ARG_RULES['MaterialUnitService.list']).toEqual([]);
    expect(ARG_RULES['MaterialUnitService.add']).toEqual(['text']);
    expect(ARG_RULES['MaterialUnitService.rename']).toEqual(['id', 'text']);
    expect(ARG_RULES['MaterialUnitService.remove']).toEqual(['id']);
  });
});
