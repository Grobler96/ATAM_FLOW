import { useCallback, useEffect, useState } from 'react';
import { rpc } from '../data/store';
import type { RoleStatus } from '../data/context';
import type { Role } from '../types';

// The role decides what every button does, so a failed lookup is retried and then shown, never quietly treated as "no role".
export function useRoleLookup(): { role: Role | null; roleStatus: RoleStatus; retryRole: () => void } {
  const [role, setRole] = useState<Role | null>(null); const [roleStatus, setRoleStatus] = useState<RoleStatus>('loading'); const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true; setRoleStatus('loading');
    (async () => {
      for (let i = 0; i < 3; i++) {
        try { const r = await rpc<Role | null>('ui_my_role'); if (!live) return; setRole(r ?? null); setRoleStatus(r ? 'ok' : 'none'); return; }
        catch { if (!live) return; await new Promise((res) => setTimeout(res, 600 * (i + 1))); }
      }
      if (live) { setRole(null); setRoleStatus('error'); }
    })();
    return () => { live = false; };
  }, [attempt]);
  const retryRole = useCallback(() => setAttempt((a) => a + 1), []);
  return { role, roleStatus, retryRole };
}
