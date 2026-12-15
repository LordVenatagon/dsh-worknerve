import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { ViewClient, ViewQueryResult } from '@worknerve/contracts/view';
import './style.css';

type Subject = 'A' | 'B';
type PageState = ViewQueryResult | { status: 'idle' | 'loading' };

function createFixtureView(subject: Subject): ViewClient {
  return {
    async query(request, signal) {
      if (request.capability !== 'requirements.read') return { status: 'unsupported' };
      const params = new URLSearchParams({ subject });
      if (request.requirementId) params.set('id', request.requirementId);
      try {
        const response = await fetch('/fixture/query?' + params, { signal });
        return response.ok ? await response.json() as ViewQueryResult : { status: 'unavailable' };
      } catch {
        return { status: signal?.aborted ? 'cancelled' : 'unavailable' };
      }
    },
    onClose(listener) {
      const source = new EventSource('/fixture/events?subject=' + subject);
      const close = () => {
        source.close();
        listener();
      };
      source.addEventListener('closed', close);
      source.addEventListener('error', close);
      return () => {
        source.removeEventListener('closed', close);
        source.removeEventListener('error', close);
        source.close();
      };
    }
  };
}

const statusText: Record<PageState['status'], string> = {
  idle: '等待查询',
  loading: '正在读取需求',
  cancelled: '查询已取消',
  unavailable: '需求不可用',
  unsupported: '该查询不受支持',
  'cursor-invalid': '续页已失效，请重新读取',
  'invalid-request': '查询参数无效',
  ok: '读取完成'
};

function RequirementQuery({ subject }: { subject: Subject }) {
  const view = useMemo(() => createFixtureView(subject), [subject]);
  const [state, setState] = useState<PageState>({ status: 'idle' });
  const [closed, setClosed] = useState(false);
  const operation = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = view.onClose(() => {
      operation.current?.abort();
      operation.current = undefined;
      setClosed(true);
      setState({ status: 'unavailable' });
    });
    return () => {
      operation.current?.abort();
      operation.current = undefined;
      unsubscribe();
    };
  }, [view]);

  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (closed) return;
    const id = new FormData(event.currentTarget).get('requirementId');
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setState({ status: 'loading' });
    const requirementId = typeof id === 'string' ? id.trim() || undefined : undefined;
    const result = await view.query({ capability: 'requirements.read', requirementId }, controller.signal);
    if (operation.current === controller) {
      operation.current = undefined;
      setState(result);
    }
  }

  function cancel() {
    operation.current?.abort();
    operation.current = undefined;
    setState({ status: 'cancelled' });
  }

  return (
    <>
      <form onSubmit={read}>
        <label className="field">
          <span>需求编号</span>
          <input name="requirementId" placeholder="留空查看获准需求" autoComplete="off" disabled={closed} />
        </label>
        <div className="actions">
          <button type="submit" disabled={closed}>读取需求</button>
          <button type="button" onClick={cancel} disabled={state.status !== 'loading'}>取消查询</button>
        </div>
      </form>
      <div className="results">
        <p role="status">{statusText[state.status]}</p>
        {state.status === 'ok' && 'requirements' in state && (
          <>
            <p className="coverage">覆盖：{state.coverage === 'complete' ? '完整' : '未知'}</p>
            <ul aria-label="获准需求">
              {state.requirements.map(item => (
                <li key={item.id}>
                  <span className="id">{item.id}</span>
                  <strong>{item.title}</strong>
                  <time dateTime={item.plannedDate}>{item.plannedDate}</time>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}

function App() {
  const [subject, setSubject] = useState<Subject>('A');
  return (
    <main>
      <header>
        <h1>WorkNerve 浏览器验收</h1>
        <p>切换合成身份，检查当前用户可以读取的需求。</p>
      </header>
      <section aria-label="合成需求查询">
        <label className="field">
          <span>合成身份</span>
          <select value={subject} onChange={event => setSubject(event.target.value === 'B' ? 'B' : 'A')}>
            <option value="A">用户 A</option>
            <option value="B">用户 B</option>
          </select>
        </label>
        <RequirementQuery key={subject} subject={subject} />
      </section>
      <button className="close" type="button" onClick={() => { void fetch('/fixture/close', { method: 'POST' }); }}>
        关闭合成数据源
      </button>
    </main>
  );
}

const container = document.getElementById('root');
if (container) createRoot(container).render(<App />);
