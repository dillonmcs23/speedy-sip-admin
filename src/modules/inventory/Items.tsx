import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { ITEM_COLUMNS, useItems, type Item } from './data'

type Draft = Omit<Item, 'id'>

const BLANK: Draft = { name: '', category: '', count_unit: 'each', per_case: 1, vendor: '', sku: '', case_cost: null, active: true, sort: 0 }

// Owners only: the list of things every store counts and orders.
export default function Items() {
  const { items, reload } = useItems(true)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(BLANK)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const categories = [...new Set((items ?? []).map((i) => i.category))]

  function edit(item: Item | null) {
    setError(null)
    if (item) {
      const { id, ...rest } = item
      setEditing(id)
      setDraft(rest)
    } else {
      setEditing('new')
      setDraft({ ...BLANK, category: categories[0] ?? 'Other', sort: (items?.[items.length - 1]?.sort ?? 0) + 1 })
    }
  }

  async function save() {
    if (!draft.name.trim()) return setError('Give it a name.')
    setBusy(true)
    const row = {
      ...draft,
      name: draft.name.trim(),
      category: draft.category.trim() || 'Other',
      count_unit: draft.count_unit.trim() || 'each',
      vendor: draft.vendor?.trim() || null,
      sku: draft.sku?.trim() || null,
      per_case: Number(draft.per_case) || 1,
      case_cost: draft.case_cost === null || String(draft.case_cost) === '' ? null : Number(draft.case_cost),
    }
    const { error } =
      editing === 'new'
        ? await supabase.from('inventory_items').insert(row).select(ITEM_COLUMNS)
        : await supabase.from('inventory_items').update(row).eq('id', editing!)
    setBusy(false)
    if (error) return setError(error.message)
    setEditing(null)
    reload()
  }

  const field = (key: keyof Draft, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input
        value={draft[key] === null ? '' : String(draft[key])}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        {...props}
      />
    </label>
  )

  const form = (
    <div className="inline-form edit-person">
      {field('name', 'Name', { maxLength: 80, autoFocus: true })}
      <label>
        Category
        <input list="inv-categories" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} />
      </label>
      {field('count_unit', 'Counted in (sleeve, bottle, box…)', { maxLength: 20 })}
      {field('per_case', 'How many per case', { type: 'number', min: 0.01, step: 'any' })}
      {field('vendor', 'Vendor', { maxLength: 80 })}
      {field('sku', 'Vendor item #', { maxLength: 40 })}
      {field('case_cost', 'Cost per case ($)', { type: 'number', min: 0, step: '0.01' })}
      {field('sort', 'Sort order', { type: 'number', step: 1 })}
      <label className="choice wide">
        <input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> Stores count and order this
      </label>
      {error && <p className="error wide">{error}</p>}
      <div className="row-actions wide">
        <button type="button" onClick={save} disabled={busy}>
          Save
        </button>
        <button type="button" className="secondary" onClick={() => setEditing(null)}>
          Cancel
        </button>
      </div>
    </div>
  )

  return (
    <div>
      <PageHead title="Items" sub="What every store counts and orders. Changes show up for all stores.">
        <button type="button" onClick={() => edit(null)} disabled={editing !== null}>
          Add item
        </button>
      </PageHead>
      <datalist id="inv-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {editing === 'new' && <div className="card">{form}</div>}
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <ul className="list card">
          {items.map((i) => (
            <li key={i.id}>
              {editing === i.id ? (
                form
              ) : (
                <button type="button" className="plain row" onClick={() => edit(i)} disabled={editing !== null}>
                  <span className="row-main">
                    <strong>
                      {i.name}
                      {!i.active && <span className="muted"> (off)</span>}
                    </strong>
                    <span className="muted small">
                      {i.category} · {i.per_case} {i.count_unit} per case
                      {i.vendor && ` · ${i.vendor}`}
                      {i.case_cost !== null && ` · $${Number(i.case_cost).toFixed(2)}/case`}
                    </span>
                  </span>
                  <span className="muted small">Edit</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
