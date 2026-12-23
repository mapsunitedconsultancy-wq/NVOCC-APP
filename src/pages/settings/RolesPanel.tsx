import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import {
  ALL_ROLE_MODULES, BUILT_IN_ROLE_LABELS, moduleLabel, planRoleDelete, usersHoldingRole,
} from '../../lib/userAdmin';
import { PERMISSION_ACTIONS, PERMISSION_ACTION_LABELS, FIXED_ROLE_ACTIONS, type CustomRoleDef } from '../../utils/rbac';

/** Fix 9 (A7): the risky actions a role may do. Custom roles tick them; fixed roles show their defaults read-only. */
const ActionGrid: React.FC<{ actions: string[]; onChange?: (next: string[]) => void }> = ({ actions, onChange }) => (
  <div className="space-y-1" data-role-actions>
    <span className="block text-[10px] uppercase text-[#A8A299] font-bold">Actions</span>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-[11px]">
      {PERMISSION_ACTIONS.map(a => (
        <label key={a} className="flex items-center gap-2 border-b border-[#1C2D4A]/60 py-0.5 text-[#F4EFE6]">
          <input
            type="checkbox"
            aria-label={`${PERMISSION_ACTION_LABELS[a]} action`}
            checked={actions.includes(a)}
            disabled={!onChange}
            onChange={e => onChange?.(e.target.checked ? [...actions, a] : actions.filter(x => x !== a))}
          />
          <span>{PERMISSION_ACTION_LABELS[a]}</span>
        </label>
      ))}
    </div>
  </div>
);

/**
 * Round 11c fix 4 (D1): Settings > Users, Roles & Logins > Roles. A Super Admin adds a company role (a name and the
 * modules it can view and edit), renames it, changes its permissions and deletes it. A role is deleted only when no user
 * holds it; otherwise the admin picks another role to move those users to first. The built-in Super Admin role is fixed.
 */
const PermissionGrid: React.FC<{
  view: string[]; edit: string[]; onChange: (view: string[], edit: string[]) => void;
}> = ({ view, edit, onChange }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-[11px]" data-role-permissions>
    <div className="col-span-full grid grid-cols-[1fr_auto_auto] gap-x-3 text-[10px] uppercase text-[#A8A299] font-bold">
      <span>Module</span><span>View</span><span>Edit</span>
    </div>
    {ALL_ROLE_MODULES.map(m => (
      <div key={m} className="grid grid-cols-[1fr_auto_auto] gap-x-3 items-center border-b border-[#1C2D4A]/60 py-0.5">
        <span className="text-[#F4EFE6]">{moduleLabel(m)}</span>
        <input
          type="checkbox"
          aria-label={`${moduleLabel(m)} view`}
          checked={view.includes(m)}
          onChange={e => {
            const nextView = e.target.checked ? [...view, m] : view.filter(x => x !== m);
            onChange(nextView, e.target.checked ? edit : edit.filter(x => x !== m));
          }}
        />
        <input
          type="checkbox"
          aria-label={`${moduleLabel(m)} edit`}
          checked={edit.includes(m)}
          onChange={e => {
            if (e.target.checked) onChange(view.includes(m) ? view : [...view, m], [...edit, m]);
            else onChange(view, edit.filter(x => x !== m));
          }}
        />
      </div>
    ))}
  </div>
);

const RoleRow: React.FC<{ role: CustomRoleDef; holders: number; onDelete: () => void }> = ({ role, holders, onDelete }) => {
  const { updateCustomRole } = useApp();
  const [name, setName] = useState(role.name);
  const [view, setView] = useState(role.view);
  const [edit, setEdit] = useState(role.edit);
  const [actions, setActions] = useState<string[]>(role.actions || []);
  const [open, setOpen] = useState(false);
  const dirty = name.trim() !== role.name || view.join(',') !== role.view.join(',') || edit.join(',') !== role.edit.join(',') || [...actions].sort().join(',') !== [...(role.actions || [])].sort().join(',');
  return (
    <div className="p-2.5 rounded-lg bg-[#0F1D33] border border-[#26395A] space-y-2" data-custom-role={role.id}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={name}
          maxLength={40}
          onChange={e => setName(e.target.value)}
          aria-label="Role name"
          className="bg-[#16263F] border border-[#26395A] rounded px-2 py-1 text-xs text-[#F4EFE6] font-semibold w-48"
        />
        <span className="text-[10px] text-[#A8A299]">{holders} user{holders === 1 ? '' : 's'} · views {view.length}, edits {edit.length} module{edit.length === 1 ? '' : 's'}</span>
        <button type="button" onClick={() => setOpen(o => !o)} className="px-2 py-1 rounded bg-[#16263F] border border-[#26395A] text-[10px] text-[#A8A299] hover:text-[#F4EFE6] font-semibold">
          {open ? 'Hide permissions' : 'Permissions'}
        </button>
        <button
          type="button"
          disabled={!dirty}
          onClick={() => { const r = updateCustomRole(role.id, { name, view, edit, actions }); if (!r.ok) return; }}
          className="px-2.5 py-1 rounded bg-[#E88B2A] text-[#0A1628] text-[10px] font-bold disabled:opacity-40"
        >
          Save
        </button>
        <button type="button" onClick={onDelete} className="ml-auto px-2.5 py-1 rounded bg-rose-950 border border-rose-800 text-rose-300 text-[10px] font-bold hover:bg-rose-900">
          Delete role
        </button>
      </div>
      {open && <PermissionGrid view={view} edit={edit} onChange={(v, e) => { setView(v); setEdit(e); }} />}
      {open && <ActionGrid actions={actions} onChange={setActions} />}
    </div>
  );
};

export const RolesPanel: React.FC = () => {
  const { customRoles, users, addCustomRole, deleteCustomRole } = useApp();
  const [newName, setNewName] = useState('');
  const [newView, setNewView] = useState<string[]>([]);
  const [newEdit, setNewEdit] = useState<string[]>([]);
  const [newActions, setNewActions] = useState<string[]>([]);
  const [showFixed, setShowFixed] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [toDelete, setToDelete] = useState<CustomRoleDef | null>(null);
  const [moveTo, setMoveTo] = useState('');

  const plan = toDelete ? planRoleDelete(users as any, toDelete.id, customRoles, moveTo || undefined) : null;
  const holders = toDelete ? usersHoldingRole(users as any, toDelete.id) : [];
  const moveOptions = toDelete
    ? [
        ...Object.keys(BUILT_IN_ROLE_LABELS).map(id => ({ id, label: BUILT_IN_ROLE_LABELS[id] })),
        ...customRoles.filter(r => r.id !== toDelete.id).map(r => ({ id: r.id, label: r.name })),
      ]
    : [];

  const submitAdd = () => {
    const res = addCustomRole(newName, newView, newEdit, newActions);
    if (res.ok) { setNewName(''); setNewView([]); setNewEdit([]); setNewActions([]); setShowAdd(false); }
  };

  return (
    <div className="border border-[#26395A] rounded-xl p-3 space-y-3 bg-[#16263F]/50" data-roles-panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-bold text-xs text-[#F4EFE6] block">Roles</span>
          <span className="text-[11px] text-[#A8A299]">
            Built-in: {Object.values(BUILT_IN_ROLE_LABELS).join(', ')}. Add your own role, choose what it can view and edit, rename it, or delete it when no user holds it.
          </span>
        </div>
        <button type="button" onClick={() => setShowAdd(s => !s)} className="px-3 py-1.5 rounded bg-[#E88B2A] text-[#0A1628] text-xs font-bold" data-add-role>
          {showAdd ? 'Close' : '+ Add Role'}
        </button>
      </div>

      {showAdd && (
        <div className="p-3 rounded-lg bg-[#0F1D33] border border-[#26395A] space-y-2">
          <input
            type="text"
            value={newName}
            maxLength={40}
            placeholder="Role name (e.g. Documentation Executive)"
            onChange={e => setNewName(e.target.value)}
            className="w-full sm:w-80 bg-[#16263F] border border-[#26395A] rounded px-2 py-1.5 text-xs text-[#F4EFE6]"
          />
          <PermissionGrid view={newView} edit={newEdit} onChange={(v, e) => { setNewView(v); setNewEdit(e); }} />
          <ActionGrid actions={newActions} onChange={setNewActions} />
          <button type="button" onClick={submitAdd} className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500">Save Role</button>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {Object.entries(BUILT_IN_ROLE_LABELS).map(([id, label]) => (
          <button type="button" key={id} onClick={() => setShowFixed(f => (f === id ? '' : id))} className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#0F1D33] border border-[#26395A] text-[#A8A299]" title="Built-in role: fixed. Click to see its actions.">
            {label} · {usersHoldingRole(users as any, id).length}
          </button>
        ))}
      </div>
      {showFixed && (FIXED_ROLE_ACTIONS as Record<string, readonly string[]>)[showFixed] && (
        <div className="p-2.5 rounded-lg bg-[#0F1D33] border border-[#26395A]" data-fixed-role-actions={showFixed}>
          <span className="block text-[11px] text-[#F4EFE6] font-semibold mb-1">{BUILT_IN_ROLE_LABELS[showFixed]}: default actions (fixed)</span>
          <ActionGrid actions={[...(FIXED_ROLE_ACTIONS as Record<string, readonly string[]>)[showFixed]]} />
          {showFixed === 'super_admin' && <p className="text-[10px] text-amber-300 mt-1">A request marked "Requires FINANCE" is decided by Finance only.</p>}
        </div>
      )}

      {customRoles.length === 0 ? (
        <p className="text-[11px] text-[#A8A299]">No custom roles yet.</p>
      ) : (
        <div className="space-y-2">
          {customRoles.map(r => (
            <RoleRow key={r.id} role={r} holders={usersHoldingRole(users as any, r.id).length} onDelete={() => { setToDelete(r); setMoveTo(''); }} />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toDelete)}
        tone="danger"
        title={`Delete the role "${toDelete?.name || ''}"?`}
        message={holders.length === 0
          ? 'No user holds this role. It will be removed and cannot be given to anyone again. This is saved in the Audit Log.'
          : `${holders.length} user${holders.length === 1 ? ' holds' : 's hold'} this role (${holders.map(h => (users.find(u => u.id === h.id)?.name || h.id)).join(', ')}). Pick the role they move to, then the role is deleted.`}
        confirmLabel={holders.length === 0 ? 'Delete role' : 'Move users and delete'}
        confirmDisabled={!plan?.allowed}
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          const res = await deleteCustomRole(toDelete.id, holders.length > 0 ? moveTo : undefined);
          if (res.ok) setToDelete(null);
        }}
      >
        {holders.length > 0 && (
          <div>
            <label className="block text-[#A8A299] font-semibold mb-1">Move these users to</label>
            <select value={moveTo} onChange={e => setMoveTo(e.target.value)} data-role-move-to className="w-full bg-[#16263F] border border-[#26395A] rounded p-2 text-[#F4EFE6]">
              <option value="">Choose a role…</option>
              {moveOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
};

