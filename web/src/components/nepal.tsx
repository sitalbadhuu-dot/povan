// Province → district → municipality pickers backed by shared/nepal.ts (the same data the server validates).
import { PROVINCES, districtsOf, municipalitiesOf } from '@shared/nepal';
import { Field, Input, Select } from './ui';

export interface LocationValue { province: string; district: string; municipality: string; ward?: number | '' }

export function LocationFields({ value, onChange, errors = {}, ward = true, required = true }: {
  value: LocationValue; onChange: (v: LocationValue) => void; errors?: Record<string, string[] | undefined>; ward?: boolean; required?: boolean;
}) {
  const munis = municipalitiesOf(value.district);
  const listId = `munis-${value.district.replace(/\W/g, '')}`;
  return (
    <>
      <Field label={`Province${required ? '' : ' (optional)'}`} error={errors.province}>
        <Select value={value.province} onChange={(e) => onChange({ ...value, province: e.target.value, district: '', municipality: '' })}>
          <option value="">Select province</option>
          {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
        </Select>
      </Field>
      <Field label="District" error={errors.district}>
        <Select value={value.district} disabled={!value.province} onChange={(e) => onChange({ ...value, district: e.target.value, municipality: '' })}>
          <option value="">{value.province ? 'Select district' : 'Choose a province first'}</option>
          {districtsOf(value.province).map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
      </Field>
      <Field label="Municipality / rural municipality" error={errors.municipality} hint={value.district && !munis.length ? 'Type the municipality name' : undefined}>
        <Input list={listId} value={value.municipality} disabled={!value.district} placeholder={munis[0] ?? 'Municipality'} onChange={(e) => onChange({ ...value, municipality: e.target.value })} />
        <datalist id={listId}>{munis.map((m) => <option key={m} value={m} />)}</datalist>
      </Field>
      {ward && (
        <Field label="Ward no." error={errors.ward}>
          <Input type="number" min={1} max={35} value={value.ward ?? ''} onChange={(e) => onChange({ ...value, ward: e.target.value ? Number(e.target.value) : '' })} />
        </Field>
      )}
    </>
  );
}
