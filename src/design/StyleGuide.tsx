// Living style guide. Mount at a route like /design to review the look on any device.
import { useState } from 'react';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  Pill,
  RepairStatusPill,
  SelectField,
  StatCard,
  SwigLogo,
  TextAreaField,
  TextField,
} from './components';
import { REPAIR_STATUSES, brand } from './tokens';

const SWATCHES = [
  { name: 'Swig Red', note: 'Pantone 1797 C', hex: brand.swigRed },
  { name: 'Burgundy', note: 'Pantone 188 C', hex: brand.swigBurgundy },
  { name: 'Black', note: 'Text, dark buttons', hex: brand.black },
  { name: 'White', note: 'Surfaces', hex: brand.white },
];

export function StyleGuide() {
  const [equip, setEquip] = useState('');
  return (
    <div className="ss-stack" style={{ gap: 24 }}>
      <PageHeader
        title="Speedy Sip look and feel"
        subtitle="Swig brand colors from the 2025 Sign Family catalogue."
        actions={<Button>Report a repair</Button>}
      />

      <Card accent>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <SwigLogo size={96} />
          <div>
            <h2>Swig badge</h2>
            <p className="ss-hint">Use on white or light gray. Never recolor or stretch it.</p>
          </div>
        </div>
      </Card>

      <section className="ss-grid">
        {SWATCHES.map((s) => (
          <Card key={s.name}>
            <div style={{ height: 56, borderRadius: 8, background: s.hex, border: '1px solid var(--color-border)' }} />
            <h3 style={{ marginTop: 12 }}>{s.name}</h3>
            <div className="ss-hint">
              {s.note} · {s.hex.toUpperCase()}
            </div>
          </Card>
        ))}
      </section>

      <Card>
        <h2 style={{ marginBottom: 12 }}>Buttons</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="dark">Dark</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div style={{ marginTop: 12 }}>
          <Button size="lg" block>
            Big phone button
          </Button>
        </div>
      </Card>

      <Card>
        <h2 style={{ marginBottom: 12 }}>Repair status</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {REPAIR_STATUSES.map((s) => (
            <RepairStatusPill key={s.key} status={s.key} />
          ))}
          <Pill>Neutral</Pill>
        </div>
      </Card>

      <section className="ss-grid">
        <StatCard label="Open repairs" value="7" note="2 waiting on parts" />
        <StatCard label="Fixed this month" value="23" />
        <StatCard label="Repair cost (MTD)" value="$1,840" note="Mark's hours + receipts" />
      </section>

      <Card>
        <h2 style={{ marginBottom: 12 }}>Form</h2>
        <SelectField label="Store" defaultValue="">
          <option value="" disabled>
            Choose a store
          </option>
          <option>Swig Nampa</option>
          <option>Swig Ten Mile</option>
        </SelectField>
        <SelectField label="What's broken?" value={equip} onChange={(e) => setEquip(e.target.value)}>
          <option value="">Choose equipment</option>
          <option>Ice machine</option>
          <option>HVAC</option>
          <option value="other">Other</option>
        </SelectField>
        {equip === 'other' && <TextField label="Other equipment" placeholder="What is it?" />}
        <TextAreaField label="What's wrong?" hint="A sentence or two is plenty." placeholder="Leaking under the front, started this morning" />
        <Button block size="lg">
          Send report
        </Button>
      </Card>

      <Card>
        <EmptyState title="No open repairs" body="Everything at this store is working." />
      </Card>
    </div>
  );
}
