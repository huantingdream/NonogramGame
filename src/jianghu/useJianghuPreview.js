import { useEffect, useState } from 'react';
import { cloudRecord, guestRecord, watchSave } from './storage.js';
import { useJianghuAccount } from './useJianghuAccount.js';

export function useJianghuPreview() {
  const session = useJianghuAccount();
  const scope = session.ready ? session.user?.uid || 'guest' : null;
  const [record, setRecord] = useState(null);
  useEffect(() => {
    if (!scope) return;
    let alive = true, sequence = 0;
    const read = async () => {
      const current = ++sequence;
      try {
        let data = scope === 'guest' ? await guestRecord() : await cloudRecord(scope);
        // An account with no save will adopt this guest's progress inside the adventure.
        if (scope !== 'guest' && !data.save) data = await guestRecord();
        let preview = data.preview;
        if (data.save && data.save.version !== 4) {
          preview = { status: 'new', caseName: '春渡送粮', title: '新篇启程', detail: '往日的江湖记录已留存。转出这一世的身世，赴芦渡帮阿禾送粮。' };
        } else if (data.save && !preview) {
          const { describeJourney } = await import('../../shared/jianghu/lobby-preview.js');
          preview = describeJourney(data.save);
        }
        if (alive && current === sequence) setRecord({ scope, preview });
      } catch { /* The entrance remains available while the connection recovers. */ }
    };
    const visible = () => { if (!document.hidden) void read(); };
    void read();
    const unsubscribe = watchSave(scope, read);
    const poll = scope !== 'guest' ? window.setInterval(visible, 60000) : null;
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    window.addEventListener('online', read);
    return () => {
      alive = false;
      unsubscribe();
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', read);
    };
  }, [scope]);
  const current = scope && record?.scope === scope ? record : null;
  return { status: current?.preview?.status || 'new', preview: current?.preview, ready: Boolean(current) };
}
