import React, { useEffect, useState } from 'react';
import { Database, Download, RefreshCw, Shield, Trash2, Upload, Users } from 'lucide-react';
import type { DatabaseBackup, UserProfile } from '../shared/gpa';
import {
  adminCreateBackup,
  adminDeleteBackup,
  adminListBackups,
  adminListUsers,
  adminRestoreBackup,
  adminUpdateUserAccess,
} from '../lib/firestoreStore';

interface AdminConsoleViewProps {
  currentUser: UserProfile;
  getIdToken: () => Promise<string | null>;
  onDataRestored: () => Promise<void>;
}

export const AdminConsoleView: React.FC<AdminConsoleViewProps> = ({
  currentUser,
  getIdToken,
  onDataRestored,
}) => {
  const [activeTab, setActiveTab] = useState<'users' | 'backups'>('users');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [backups, setBackups] = useState<DatabaseBackup[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [backupNote, setBackupNote] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const loadAdminData = async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const [fetchedUsers, fetchedBackups] = await Promise.all([
        adminListUsers(),
        adminListBackups(),
      ]);
      setUsers(fetchedUsers);
      setBackups(
        fetchedBackups.sort((a, b) => String(b.id).localeCompare(String(a.id)))
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, []);

  const handleToggleRole = async (u: UserProfile) => {
    if (u.uid === currentUser.uid) {
      setErrorMessage('You cannot remove your own administrator access.');
      return;
    }
    setIsBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const nextRole = u.role === 'admin' ? 'student' : 'admin';
      await adminUpdateUserAccess(u.uid, u.email, nextRole, u.status);
      setUsers((prev) => prev.map((item) => (item.uid === u.uid ? { ...item, role: nextRole } : item)));
      setStatusMessage(`Updated ${u.email} role to ${nextRole}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update user role.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleStatus = async (u: UserProfile) => {
    if (u.uid === currentUser.uid) {
      setErrorMessage('You cannot suspend your own active admin account.');
      return;
    }
    setIsBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const nextStatus = u.status === 'active' ? 'suspended' : 'active';
      await adminUpdateUserAccess(u.uid, u.email, u.role, nextStatus);
      setUsers((prev) => prev.map((item) => (item.uid === u.uid ? { ...item, status: nextStatus } : item)));
      setStatusMessage(`Account ${u.email} is now ${nextStatus}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update account status.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const created = await adminCreateBackup(currentUser.uid, currentUser.email, backupNote, token);
      setBackups((prev) => [created, ...prev]);
      setBackupNote('');
      setStatusMessage(
        `Backup ${created.id} created (${created.userCount} users, ${created.termCount} terms, checksum ${created.checksum}).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDownloadBackup = (backup: DatabaseBackup) => {
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folio-gpa-backup-${backup.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFromSnapshot = async (
    snapshotUsers: Record<string, unknown>[],
    snapshotTerms: Record<string, unknown>[],
    label: string
  ) => {
    setIsBusy(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Authentication token unavailable.');
      const res = await adminRestoreBackup(snapshotUsers, snapshotTerms, token);
      await loadAdminData();
      await onDataRestored();
      setStatusMessage(
        `Restored ${res.restoredUsers} user accounts and ${res.restoredTerms} academic terms from ${label}.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        snapshotUsers?: Record<string, unknown>[];
        snapshotTerms?: Record<string, unknown>[];
      };
      if (!Array.isArray(parsed.snapshotUsers) || !Array.isArray(parsed.snapshotTerms)) {
        throw new Error('Uploaded JSON must contain snapshotUsers and snapshotTerms arrays.');
      }
      await handleRestoreFromSnapshot(parsed.snapshotUsers, parsed.snapshotTerms, file.name);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteBackup = async (backupId: string) => {
    setIsBusy(true);
    setErrorMessage('');
    try {
      await adminDeleteBackup(backupId);
      setBackups((prev) => prev.filter((b) => b.id !== backupId));
      setStatusMessage(`Deleted backup ${backupId}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete backup.');
    } finally {
      setIsBusy(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    return (
      !q ||
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs text-[#56D364] font-bold mb-1.5">
              Administrator Console · {currentUser.email}
            </p>
            <h1 className="font-editorial text-3xl font-bold text-white">
              User Accounts &amp; Database Backups
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#0D1117] border border-white/10 rounded-md">
              <button
                type="button"
                onClick={() => setActiveTab('users')}
                className={`inline-flex items-center gap-1.5 font-mono px-3 py-1.5 text-xs rounded transition-colors whitespace-nowrap ${
                  activeTab === 'users'
                    ? 'bg-[#21262D] text-white border border-white/10 font-bold'
                    : 'text-[#8B949E] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Accounts ({users.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('backups')}
                className={`inline-flex items-center gap-1.5 font-mono px-3 py-1.5 text-xs rounded transition-colors whitespace-nowrap ${
                  activeTab === 'backups'
                    ? 'bg-[#21262D] text-white border border-white/10 font-bold'
                    : 'text-[#8B949E] hover:text-white'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                Backups ({backups.length})
              </button>
            </div>

            <button
              type="button"
              onClick={loadAdminData}
              disabled={isLoading}
              aria-label="Refresh admin records"
              className="p-2 bg-[#0D1117] border border-white/10 rounded text-[#8B949E] hover:text-white hover:border-white/25 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="mt-4 p-3 border border-[#2EA043]/40 bg-[#238636]/15 text-[#56D364] font-mono text-xs rounded">
            {statusMessage}
          </div>
        )}
        {errorMessage && (
          <div className="mt-4 p-3 border border-[#F85149]/30 bg-[#F85149]/10 text-[#F0F6FC] font-mono text-xs rounded">
            {errorMessage}
          </div>
        )}
      </section>

      {activeTab === 'users' ? (
        <section className="bg-[#161B22] border border-white/10 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-white/10 bg-[#11151C] flex flex-wrap items-center justify-between gap-4">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filter users by name, email, or role..."
              className="w-full sm:w-80 px-3 py-1.5 font-mono text-xs bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
            />
            <span className="font-mono text-xs text-[#8B949E]">
              Showing {filteredUsers.length} of {users.length} accounts
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-white/10 font-mono text-[11px] uppercase tracking-wider text-[#8B949E] bg-[#0D1117]/60">
                  <th className="py-3 pl-6 pr-3">Account</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Cum. GPA</th>
                  <th className="py-3 px-3 text-right">Credits / Terms</th>
                  <th className="py-3 pl-3 pr-6 text-right">Manage Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-white/[0.02]">
                    <td className="py-3 pl-6 pr-3">
                      <p className="font-medium text-white">{u.displayName}</p>
                      <p className="font-mono text-xs text-[#8B949E]">{u.email}</p>
                    </td>
                    <td className="py-3 px-3 text-xs font-mono">
                      <span className={u.role === 'admin' ? 'font-bold text-[#56D364]' : 'text-[#8B949E]'}>
                        {u.role}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs font-medium">
                      <span className={u.status === 'suspended' ? 'text-[#F85149]' : 'text-[#58A6FF]'}>
                        {u.status === 'suspended' ? 'Suspended' : 'Active'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-white">
                      {Number(u.cumulativeGpa || 0).toFixed(3)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#8B949E]">
                      {Number(u.totalCredits || 0).toFixed(1)} cr · {u.termCount || 0} terms
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || u.uid === currentUser.uid}
                          onClick={() => handleToggleRole(u)}
                          className="inline-flex items-center gap-1 font-mono px-2.5 py-1 text-xs bg-[#0D1117] text-[#F0F6FC] border border-white/10 rounded hover:border-white/25 disabled:opacity-40 whitespace-nowrap"
                        >
                          <Shield className="w-3 h-3" />
                          {u.role === 'admin' ? 'Make Student' : 'Make Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || u.uid === currentUser.uid}
                          onClick={() => handleToggleStatus(u)}
                          className={`font-mono px-2.5 py-1 text-xs border rounded disabled:opacity-40 whitespace-nowrap ${
                            u.status === 'active'
                              ? 'border-[#F85149]/30 text-[#F85149] hover:bg-[#F85149]/10'
                              : 'border-[#56D364]/40 text-[#56D364] hover:bg-[#238636]/15'
                          }`}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Create & Import Backup Controls */}
          <section className="bg-[#161B22] border border-white/10 rounded-lg p-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleCreateBackup} className="space-y-3">
                <h2 className="font-editorial text-lg font-bold text-white">
                  Create Database Snapshot
                </h2>
                <p className="text-xs text-[#8B949E]">
                  Captures all registered user profiles and academic terms, verified with a SHA-256 checksum.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={backupNote}
                    onChange={(e) => setBackupNote(e.target.value)}
                    placeholder="Snapshot label (e.g. Pre-finals archive)"
                    maxLength={300}
                    className="flex-1 px-3 py-2 font-mono text-xs bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
                  />
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="px-4 py-2 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {isBusy ? 'Creating...' : 'Create Backup'}
                  </button>
                </div>
              </form>

              <div className="space-y-3 lg:border-l lg:border-white/10 lg:pl-6">
                <h2 className="font-editorial text-lg font-bold text-white">
                  Restore from JSON Archive
                </h2>
                <p className="text-xs text-[#8B949E]">
                  Upload a downloaded backup JSON file. Schema integrity is verified before restoring records.
                </p>
                <label className="inline-flex items-center gap-2 px-4 py-2 font-mono text-xs bg-[#0D1117] border border-white/15 rounded text-white hover:border-[#56D364] cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-[#58A6FF]" />
                  <span>Upload &amp; Restore JSON Backup</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={handleUploadBackupFile}
                    disabled={isBusy}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Backups List */}
          <section className="bg-[#161B22] border border-white/10 rounded-lg overflow-hidden">
            {backups.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-white/10 font-mono text-[11px] uppercase tracking-wider text-[#8B949E] bg-[#11151C]">
                      <th className="py-3 pl-6 pr-3">Snapshot ID &amp; Note</th>
                      <th className="py-3 px-3">Created By</th>
                      <th className="py-3 px-3 text-right">Records</th>
                      <th className="py-3 px-3">Checksum</th>
                      <th className="py-3 pl-3 pr-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {backups.map((b) => (
                      <tr key={b.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 pl-6 pr-3">
                          <p className="font-medium text-white">{b.note}</p>
                          <p className="font-mono text-xs text-[#58A6FF]">{b.id}</p>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-[#8B949E]">{b.createdByEmail}</td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-[#F0F6FC]">
                          {b.userCount} users · {b.termCount} terms
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-[#8B949E]">{b.checksum}</td>
                        <td className="py-3 pl-3 pr-6 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDownloadBackup(b)}
                              className="inline-flex items-center gap-1 font-mono px-2.5 py-1 text-xs bg-[#0D1117] text-[#F0F6FC] border border-white/10 rounded hover:border-white/25 whitespace-nowrap"
                            >
                              <Download className="w-3 h-3" />
                              Download
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleRestoreFromSnapshot(b.snapshotUsers, b.snapshotTerms, b.id)
                              }
                              className="font-mono px-2.5 py-1 text-xs border border-[#56D364]/40 text-[#56D364] rounded hover:bg-[#238636]/15 disabled:opacity-40 whitespace-nowrap"
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteBackup(b.id)}
                              aria-label={`Delete backup ${b.id}`}
                              className="p-1.5 text-[#8B949E] hover:text-[#F85149]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-6 py-10 text-center text-sm text-[#8B949E]">
                No database backup snapshots created yet. Create your first snapshot above.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
