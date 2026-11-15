window.__ModuleLoader__.load({
  id: 'improve-toolkit',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React;

    const STORAGE_KEY = 'improve-toolkit:memory-project';
    const messages = {
      en: {
        title: 'Memories',
        subtitle: 'View and manage project and global memories shared by every Improve Toolkit host.',
        projectTab: 'Project',
        globalTab: 'Global',
        projectDirectory: 'Project directory',
        selectDirectory: 'Choose directory',
        refresh: 'Refresh',
        search: 'Search',
        searchPlaceholder: 'Search memory text',
        add: 'Add memory',
        newEntry: 'New memory',
        editEntry: 'Edit memory',
        detail: 'Memory detail',
        target: 'Target',
        targetMemory: 'Environment / knowledge',
        targetUser: 'User / preference',
        startup: 'Include in startup brief',
        startupOn: 'Startup brief',
        startupOff: 'Recall only',
        content: 'Content',
        contentPlaceholder: 'Write one self-contained fact, preference, or constraint. Put the main point on the first line.',
        save: 'Save',
        cancel: 'Cancel',
        delete: 'Delete',
        confirmDelete: 'Confirm delete',
        back: 'Back to list',
        loading: 'Loading…',
        empty: 'No memories in this scope.',
        emptyProject: 'Select a project directory to view its memories.',
        entryCount: '{count} entries',
        loadMore: 'Load more',
        saved: 'Memory saved.',
        updated: 'Memory updated.',
        deleted: 'Memory deleted.',
        required: 'Content is required.',
        error: 'The request failed.',
        conflict: 'The memory changed after you opened it. Refresh and try again.',
        globalHint: 'Global memory is shared by every project of this OS user on this machine. The project directory is only used for path validation.',
        projectHint: 'Project memory is stored under .improve-toolkit/memories in the selected directory.',
        charCount: '{count} chars',
        entryId: 'Entry ID',
        revision: 'Revision',
        startupHint: 'Startup entries appear in a bounded summary. Recall-only entries stay available through memory recall.',
        targetHint: 'User entries describe the user and how they collaborate. Environment entries describe the project, tools, and external resources.',
        close: 'Close',
        searchHint: 'Press Enter to search, or clear the field and refresh to browse.',
      },
      zh: {
        title: '记忆',
        subtitle: '查看和管理 Improve Toolkit 各宿主共用的项目记忆与全局记忆。',
        projectTab: '项目记忆',
        globalTab: '全局记忆',
        projectDirectory: '项目目录',
        selectDirectory: '选择目录',
        refresh: '刷新',
        search: '搜索',
        searchPlaceholder: '搜索记忆正文',
        add: '新增记忆',
        newEntry: '新增记忆',
        editEntry: '编辑记忆',
        detail: '记忆详情',
        target: '分类',
        targetMemory: '环境 / 知识',
        targetUser: '用户 / 偏好',
        startup: '进入启动摘要',
        startupOn: '启动摘要',
        startupOff: '仅按需检索',
        content: '正文',
        contentPlaceholder: '写一条可独立理解的事实、偏好或约束。第一行写要点。',
        save: '保存',
        cancel: '取消',
        delete: '删除',
        confirmDelete: '确认删除',
        back: '返回列表',
        loading: '正在加载…',
        empty: '这个范围还没有记忆。',
        emptyProject: '请选择项目目录，然后查看项目记忆。',
        entryCount: '共 {count} 条',
        loadMore: '加载更多',
        saved: '记忆已保存。',
        updated: '记忆已更新。',
        deleted: '记忆已删除。',
        required: '正文不能为空。',
        error: '请求失败。',
        conflict: '记忆在你打开后已被修改。刷新后重试。',
        globalHint: '全局记忆由本机同一系统用户的所有项目共用。项目目录只用于检查路径是否冲突。',
        projectHint: '项目记忆保存在所选目录的 .improve-toolkit/memories 下。',
        charCount: '{count} 字符',
        entryId: '条目引用',
        revision: '版本',
        startupHint: '启动条目进入有字符上限的摘要；仅检索条目仍可通过记忆召回读取。',
        targetHint: '用户条目描述用户本人及协作方式；环境条描述项目、工具和外部资源。',
        close: '关闭',
        searchHint: '按 Enter 搜索；清空搜索框后刷新可浏览全部条目。',
      },
    };

    function parseJsonValue(input) {
      if (input === null || typeof input === 'string' || typeof input === 'boolean') return input;
      if (typeof input === 'number' && Number.isFinite(input)) return input;
      if (Array.isArray(input)) return input.map(parseJsonValue);
      if (input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype) {
        return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, parseJsonValue(value)]));
      }
      throw new Error('Expected a JSON value');
    }

    const jsonCodec = {
      mode: 'strict',
      typeSymbol: 'improve-toolkit#Json',
      create: () => ({ parse: parseJsonValue }),
    };

    const memoryRemote = {
      package: 'improve-toolkit',
      descriptors: ['state', 'mutate'].map((method) => ({
        id: `improve-toolkit#Memory.${method}`,
        service: 'improveMemory',
        namespace: 'improveMemory',
        method,
        invocation: { kind: 'direct' },
        parameters: [{ name: 'request', wire: 'request', source: 'json', codec: jsonCodec }],
        cancellation: { parameter: 'signal' },
        result: jsonCodec,
      })),
    };

    function format(template, values) {
      return template.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key] ?? ''));
    }

    function storedPath() {
      try {
        return window.localStorage.getItem(STORAGE_KEY) || '';
      } catch {
        return '';
      }
    }

    function persistPath(path) {
      try {
        if (path) window.localStorage.setItem(STORAGE_KEY, path);
        else window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // A browser that blocks storage still keeps the in-memory selection.
      }
    }

    function Badge({ children, tone }) {
      const colors = {
        neutral: ['var(--dsw-alias-bg-layer-2)', 'var(--dsw-alias-label-secondary)'],
        brand: ['var(--dsw-alias-brand-primary)', '#fff'],
        warn: ['var(--dsw-alias-state-warn-primary)', '#111'],
      };
      const [background, color] = colors[tone] || colors.neutral;
      return h('span', {
        style: {
          display: 'inline-flex', alignItems: 'center', borderRadius: '999px',
          padding: '1px 8px', fontSize: '11px', lineHeight: '18px',
          background, color, whiteSpace: 'nowrap',
        },
      }, children);
    }

    function Icon({ size = 22, active = false }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: active ? 1.9 : 1.6,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('path', { d: 'M5 4.5h11.5A2.5 2.5 0 0 1 19 7v13H7.5A2.5 2.5 0 0 1 5 17.5z' }),
      h('path', { d: 'M5 17.5A2.5 2.5 0 0 1 7.5 15H19' }),
      h('path', { d: 'M8.5 8h7M8.5 11.5h7M8.5 15h4' }));
    }

    function Styles() {
      return h('style', null, `
.improve-memory-page {
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: 28px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
}
.improve-memory-inner { max-width: 1080px; margin: 0 auto; }
.improve-memory-header { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; justify-content: space-between; }
.improve-memory-title { font-size: 22px; font-weight: 650; margin: 0; }
.improve-memory-subtitle { margin: 6px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.5; }
.improve-memory-tabs { display: flex; gap: 6px; margin: 20px 0 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.improve-memory-tab { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); padding: 8px 12px; border-radius: 8px 8px 0 0; cursor: pointer; font: inherit; font-size: 13px; }
.improve-memory-tab[data-active="true"] { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); box-shadow: inset 0 -2px 0 var(--dsw-alias-brand-primary); }
.improve-memory-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.improve-memory-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.improve-memory-input, .improve-memory-select, .improve-memory-textarea {
  box-sizing: border-box; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 7px 9px;
  font: inherit; font-size: 13px; min-width: 0;
}
.improve-memory-input:focus, .improve-memory-select:focus, .improve-memory-textarea:focus { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.improve-memory-textarea { width: 100%; min-height: 160px; resize: vertical; line-height: 1.55; }
.improve-memory-button { appearance: none; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 7px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.improve-memory-button:hover { border-color: var(--dsw-alias-border-l2); }
.improve-memory-button:disabled { opacity: .55; cursor: default; }
.improve-memory-button[data-primary="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: #fff; }
.improve-memory-button[data-danger="true"] { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.improve-memory-panel { margin-top: 16px; }
.improve-memory-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 16px; }
.improve-memory-list { display: flex; flex-direction: column; gap: 8px; margin-top: 14px; }
.improve-memory-row { display: flex; gap: 12px; align-items: flex-start; width: 100%; text-align: left; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: inherit; border-radius: 10px; padding: 12px 14px; cursor: pointer; font: inherit; }
.improve-memory-row:hover { border-color: var(--dsw-alias-border-l2); }
.improve-memory-row-main { flex: 1; min-width: 0; }
.improve-memory-summary { font-size: 13px; line-height: 1.5; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.improve-memory-meta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.improve-memory-empty { color: var(--dsw-alias-label-secondary); font-size: 13px; padding: 28px 0; text-align: center; }
.improve-memory-error { margin-top: 12px; padding: 10px 12px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 8px; color: var(--dsw-alias-state-error-primary); font-size: 13px; }
.improve-memory-notice { margin-top: 12px; padding: 10px 12px; border: 1px solid var(--dsw-alias-state-success-primary); border-radius: 8px; color: var(--dsw-alias-state-success-primary); font-size: 13px; }
.improve-memory-hint { margin-top: 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.improve-memory-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.improve-memory-detail-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
.improve-memory-content { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; font-size: 13px; margin: 12px 0 0; }
.improve-memory-kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin-top: 14px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.improve-memory-kv code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.improve-memory-check { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; line-height: 1.5; }
.improve-memory-check input { margin-top: 3px; }
@media (max-width: 720px) {
  .improve-memory-page { padding: 16px; }
  .improve-memory-toolbar { width: 100%; }
  .improve-memory-toolbar .improve-memory-input { flex: 1 1 160px; }
}
`);
    }

    /**
     * Workspace rows for the project picker.
     *
     * DSH hands a main-panel occupant no `useWorkspaces` prop, so read the
     * Workspace service snapshot as the fallback. A host that does provide the
     * hook wins; a host without the service leaves the manual directory picker.
     */
    function useWorkspaceItems(useWorkspaces, workspaces) {
      const source = workspaces?.list;
      const subscribe = useCallback(
        (listener) => (source ? source.subscribe(listener) : () => {}),
        [source],
      );
      const getSnapshot = useCallback(
        () => (source ? source.getSnapshot() : undefined),
        [source],
      );
      const snapshot = useSyncExternalStore(subscribe, getSnapshot);
      const useProvided = useWorkspaces || (() => undefined);
      const providedItems = useProvided((state) => state.items);
      return providedItems ?? snapshot?.items ?? [];
    }

    function MemoryPage({ useWorkspaces, workspaces, uiWorkspace, locale, remote }) {
      const [, setLocaleTick] = useState(0);
      useEffect(() => locale.subscribe(() => setLocaleTick((value) => value + 1)), [locale]);
      const t = locale.bind('improve-toolkit');
      const workspaceItems = useWorkspaceItems(useWorkspaces, workspaces);
      const [tab, setTab] = useState('project');
      const [projectPath, setProjectPath] = useState(storedPath);
      const [query, setQuery] = useState('');
      const [entries, setEntries] = useState([]);
      const [revision, setRevision] = useState(null);
      const [nextOffset, setNextOffset] = useState(null);
      const [truncated, setTruncated] = useState(false);
      const [loading, setLoading] = useState(false);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const [selected, setSelected] = useState(null);
      const [editor, setEditor] = useState(null);
      const [confirming, setConfirming] = useState(false);
      const requestId = useRef(0);

      useEffect(() => {
        if (!projectPath && workspaceItems.length > 0) {
          setProjectPath(workspaceItems[0].path);
        }
      }, [workspaceItems, projectPath]);

      useEffect(() => {
        setSelected(null);
        setEditor(null);
        setConfirming(false);
        setNotice('');
        if (tab === 'project' && !projectPath) {
          setEntries([]);
          return;
        }
        void load(false);
      }, [tab, projectPath]);

      function choosePath(path) {
        setProjectPath(path);
        persistPath(path);
      }

      function messageOf(data) {
        if (data?.code === 'REVISION_CONFLICT') return t('conflict');
        return data?.error || t('error');
      }

      async function invoke(method, request) {
        const transport = await remote[method](request);
        if (!transport?.ok) throw new Error(transport?.error?.message || 'Remote connection unavailable');
        return transport.value;
      }

      async function load(append) {
        const offset = append ? nextOffset : 0;
        if (append && offset === null) return;
        const id = ++requestId.current;
        setLoading(true);
        setError('');
        try {
          const reply = await invoke('state', {
            projectDir: projectPath || undefined,
            scope: tab,
            query: query || undefined,
            mode: query ? 'relevant' : 'browse',
            limit: 20,
            offset: offset || 0,
            expectedRevision: append ? revision : undefined,
          });
          if (id !== requestId.current) return;
          if (!reply?.ok) {
            setError(reply?.error?.message || t('error'));
            return;
          }
          const data = reply.data;
          if (!data?.success) {
            setError(messageOf(data));
            return;
          }
          const page = Array.isArray(data.entries) ? data.entries : [];
          setEntries((current) => {
            if (!append) return page;
            const known = new Set(current.map((entry) => entry.entry_id));
            return [...current, ...page.filter((entry) => !known.has(entry.entry_id))];
          });
          setRevision(data.revision ?? null);
          setNextOffset(data.next_offset ?? null);
          setTruncated(Boolean(data.truncated));
        } catch (failure) {
          if (id === requestId.current) setError(failure instanceof Error ? failure.message : String(failure));
        } finally {
          if (id === requestId.current) setLoading(false);
        }
      }

      async function openEntry(entry) {
        setBusy(true);
        setError('');
        setNotice('');
        setEditor(null);
        setConfirming(false);
        try {
          const reply = await invoke('state', {
            projectDir: projectPath || undefined,
            scope: tab,
            mode: 'get',
            entryId: entry.entry_id,
          });
          if (!reply?.ok) {
            setError(reply?.error?.message || t('error'));
            return;
          }
          const data = reply.data;
          if (!data?.success) {
            setError(messageOf(data));
            return;
          }
          const full = data.entries?.[0];
          if (full) setSelected({ entry: full, revision: data.revision });
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        } finally {
          setBusy(false);
        }
      }

      function startNew() {
        setSelected(null);
        setConfirming(false);
        setError('');
        setNotice('');
        setEditor({ mode: 'new', content: '', target: 'memory', startup: true });
      }

      function startEdit() {
        if (!selected) return;
        setError('');
        setNotice('');
        setEditor({
          mode: 'edit',
          entry: selected.entry,
          content: selected.entry.content ?? '',
          target: selected.entry.target || 'memory',
          startup: selected.entry.startup !== false,
          revision: selected.revision,
        });
      }

      async function save() {
        if (!editor) return;
        if (!editor.content.trim()) {
          setError(t('required'));
          return;
        }
        setBusy(true);
        setError('');
        setNotice('');
        try {
          const reply = await invoke('mutate', {
            projectDir: projectPath || undefined,
            scope: tab,
            action: editor.mode === 'new' ? 'add' : 'replace',
            target: editor.target,
            content: editor.content,
            entryId: editor.entry?.entry_id,
            expectedRevision: editor.revision,
            startup: editor.startup,
          });
          if (!reply?.ok) {
            setError(reply?.error?.message || t('error'));
            return;
          }
          const data = reply.data;
          if (!data?.success) {
            setError(messageOf(data));
            return;
          }
          setNotice(t(editor.mode === 'new' ? 'saved' : 'updated'));
          setEditor(null);
          setSelected(null);
          await load(false);
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        } finally {
          setBusy(false);
        }
      }

      async function removeEntry() {
        if (!selected) return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
          const reply = await invoke('mutate', {
            projectDir: projectPath || undefined,
            scope: tab,
            action: 'remove',
            target: selected.entry.target || 'memory',
            entryId: selected.entry.entry_id,
            expectedRevision: selected.revision,
          });
          if (!reply?.ok) {
            setError(reply?.error?.message || t('error'));
            return;
          }
          const data = reply.data;
          if (!data?.success) {
            setError(messageOf(data));
            return;
          }
          setNotice(t('deleted'));
          setSelected(null);
          setConfirming(false);
          await load(false);
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        } finally {
          setBusy(false);
        }
      }

      async function pickDirectory() {
        try {
          const path = await uiWorkspace?.pickDirectory?.();
          if (path) choosePath(path);
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      }

      function submitSearch(event) {
        event.preventDefault();
        void load(false);
      }

      const tabs = h('div', { className: 'improve-memory-tabs', role: 'tablist' },
        ['project', 'global'].map((value) => h('button', {
          key: value,
          type: 'button',
          role: 'tab',
          className: 'improve-memory-tab',
          'data-active': String(tab === value),
          'aria-selected': tab === value,
          onClick: () => setTab(value),
        }, t(value === 'project' ? 'projectTab' : 'globalTab'))));

      const projectField = tab === 'project'
        ? h('div', { className: 'improve-memory-field', style: { flex: '1 1 280px' } },
            h('span', null, t('projectDirectory')),
            h('div', { style: { display: 'flex', gap: '6px' } },
              h('select', {
                className: 'improve-memory-select',
                style: { flex: '1 1 auto' },
                value: projectPath,
                onChange: (event) => choosePath(event.target.value),
              },
              workspaceItems.length === 0 ? h('option', { value: '' }, t('selectDirectory')) : null,
              projectPath && !workspaceItems.some((item) => item.path === projectPath)
                ? h('option', { value: projectPath }, projectPath) : null,
              workspaceItems.map((item) => h('option', { key: item.workspaceId, value: item.path }, item.title || item.path))),
              h('button', { type: 'button', className: 'improve-memory-button', onClick: pickDirectory }, t('selectDirectory'))))
        : h('div', { className: 'improve-memory-hint', style: { flex: '1 1 100%' } }, t('globalHint'));

      const header = h('div', { className: 'improve-memory-inner' },
        h('div', { className: 'improve-memory-header' },
          h('div', null,
            h('h1', { className: 'improve-memory-title' }, t('title')),
            h('p', { className: 'improve-memory-subtitle' }, t('subtitle'))),
          h('button', { type: 'button', className: 'improve-memory-button', onClick: () => void load(false), disabled: loading || busy }, t('refresh'))),
        tabs,
        h('div', { className: 'improve-memory-toolbar' },
          projectField,
          h('form', { onSubmit: submitSearch, style: { display: 'flex', gap: '6px', flex: '0 1 280px' } },
            h('input', {
              className: 'improve-memory-input',
              style: { flex: '1 1 auto' },
              value: query,
              placeholder: t('searchPlaceholder'),
              onChange: (event) => setQuery(event.target.value),
            }),
            h('button', { type: 'submit', className: 'improve-memory-button', disabled: loading || busy }, t('search'))),
          h('button', { type: 'button', className: 'improve-memory-button', 'data-primary': 'true', onClick: startNew, disabled: busy || (tab === 'project' && !projectPath) }, t('add'))),
        error ? h('div', { className: 'improve-memory-error', role: 'alert' }, error) : null,
        notice ? h('div', { className: 'improve-memory-notice', role: 'status' }, notice) : null,
        h('div', { className: 'improve-memory-hint' }, tab === 'project' ? t('projectHint') : t('globalHint')),
        h('div', { className: 'improve-memory-panel' }, renderPanel()));

      function renderEditor() {
        return h('div', { className: 'improve-memory-card' },
          h('div', { className: 'improve-memory-detail-head' },
            h('strong', null, t(editor.mode === 'new' ? 'newEntry' : 'editEntry')),
            h('button', { type: 'button', className: 'improve-memory-button', onClick: () => setEditor(null), disabled: busy }, t('cancel'))),
          h('div', { className: 'improve-memory-actions' },
            h('label', { className: 'improve-memory-field', style: { flex: '0 1 240px' } },
              h('span', null, t('target')),
              h('select', {
                className: 'improve-memory-select',
                value: editor.target,
                onChange: (event) => setEditor({ ...editor, target: event.target.value }),
              },
              h('option', { value: 'memory' }, t('targetMemory')),
              h('option', { value: 'user' }, t('targetUser'))))),
          h('div', { className: 'improve-memory-hint' }, t('targetHint')),
          h('div', { className: 'improve-memory-field', style: { marginTop: '12px' } },
            h('span', null, t('content')),
            h('textarea', {
              className: 'improve-memory-textarea',
              value: editor.content,
              placeholder: t('contentPlaceholder'),
              onChange: (event) => setEditor({ ...editor, content: event.target.value }),
            })),
          h('label', { className: 'improve-memory-check', style: { marginTop: '12px' } },
            h('input', {
              type: 'checkbox',
              checked: editor.startup,
              onChange: (event) => setEditor({ ...editor, startup: event.target.checked }),
            }),
            h('span', null, t('startup'))),
          h('div', { className: 'improve-memory-hint' }, t('startupHint')),
          h('div', { className: 'improve-memory-actions' },
            h('button', { type: 'button', className: 'improve-memory-button', 'data-primary': 'true', onClick: save, disabled: busy }, t('save')),
            h('button', { type: 'button', className: 'improve-memory-button', onClick: () => setEditor(null), disabled: busy }, t('cancel'))));
      }

      function renderDetail() {
        const entry = selected.entry;
        return h('div', { className: 'improve-memory-card' },
          h('div', { className: 'improve-memory-detail-head' },
            h('strong', null, t('detail')),
            h('div', { className: 'improve-memory-actions', style: { marginTop: 0 } },
              h('button', { type: 'button', className: 'improve-memory-button', onClick: () => setSelected(null), disabled: busy }, t('back')),
              h('button', { type: 'button', className: 'improve-memory-button', onClick: startEdit, disabled: busy }, t('editEntry')))),
          h('div', { className: 'improve-memory-meta' },
            h(Badge, { tone: entry.target === 'user' ? 'brand' : 'neutral' }, t(entry.target === 'user' ? 'targetUser' : 'targetMemory')),
            h(Badge, { tone: entry.startup === false ? 'neutral' : 'warn' }, t(entry.startup === false ? 'startupOff' : 'startupOn'))),
          h('p', { className: 'improve-memory-content' }, entry.content || ''),
          h('div', { className: 'improve-memory-kv' },
            h('span', null, t('entryId')), h('code', null, entry.entry_id || ''),
            h('span', null, t('revision')), h('code', null, selected.revision || ''),
            h('span', null, t('target')), h('span', null, t(entry.target === 'user' ? 'targetUser' : 'targetMemory'))),
          h('div', { className: 'improve-memory-actions' },
            confirming
              ? h(React.Fragment, null,
                  h('button', { type: 'button', className: 'improve-memory-button', 'data-danger': 'true', onClick: removeEntry, disabled: busy }, t('confirmDelete')),
                  h('button', { type: 'button', className: 'improve-memory-button', onClick: () => setConfirming(false), disabled: busy }, t('cancel')))
              : h('button', { type: 'button', className: 'improve-memory-button', 'data-danger': 'true', onClick: () => setConfirming(true), disabled: busy }, t('delete'))));
      }

      function renderList() {
        if (tab === 'project' && !projectPath) {
          return h('div', { className: 'improve-memory-empty' }, t('emptyProject'));
        }
        if (loading && entries.length === 0) {
          return h('div', { className: 'improve-memory-empty' }, t('loading'));
        }
        if (entries.length === 0) {
          return h('div', { className: 'improve-memory-empty' }, t('empty'));
        }
        return h(React.Fragment, null,
          h('div', { className: 'improve-memory-meta' }, format(t('entryCount'), { count: entries.length })),
          h('div', { className: 'improve-memory-list' },
            entries.map((entry) => h('button', {
              key: entry.entry_id,
              type: 'button',
              className: 'improve-memory-row',
              onClick: () => void openEntry(entry),
              disabled: busy,
            },
            h('div', { className: 'improve-memory-row-main' },
              h('div', { className: 'improve-memory-summary' }, entry.summary || entry.content || ''),
              h('div', { className: 'improve-memory-meta' },
                h(Badge, { tone: entry.target === 'user' ? 'brand' : 'neutral' }, t(entry.target === 'user' ? 'targetUser' : 'targetMemory')),
                h(Badge, { tone: entry.startup === false ? 'neutral' : 'warn' }, t(entry.startup === false ? 'startupOff' : 'startupOn')),
                h('span', null, format(t('charCount'), { count: entry.content_chars ?? 0 }))))))),
          truncated && nextOffset !== null
            ? h('div', { className: 'improve-memory-actions' },
                h('button', { type: 'button', className: 'improve-memory-button', onClick: () => void load(true), disabled: loading || busy }, t('loadMore')))
            : null);
      }

      function renderPanel() {
        if (editor) return renderEditor();
        if (selected) return renderDetail();
        return renderList();
      }

      return h('div', { className: 'improve-memory-page' }, h(Styles), header);
    }

    async function mount(ctx) {
      await ctx.remote.$mount(memoryRemote);
      ctx.plugin({
        name: 'improve-memory-view',
        inject: ['slots', 'locale', 'remote.improveMemory', 'uiWorkspace'],
        apply(view) {
          view.effect(() => view.locale.register('improve-toolkit', 'en', messages.en));
          view.effect(() => view.locale.register('improve-toolkit', 'zh', messages.zh));
          const t = view.locale.bind('improve-toolkit');
          const remote = view.get('remote.improveMemory');
          const uiWorkspace = view.get('uiWorkspace');
          const Page = (props) => h(MemoryPage, {
            ...props,
            remote,
            uiWorkspace,
            workspaces: view.get('workspaces'),
            locale: view.locale,
          });
          view.slots.inject('sidebar.panellist', () => view.slots.register({
            name: 'sidebar.panellist',
            id: 'improve-memory',
            order: 30,
            label: () => t('title'),
          }, Icon));
          view.slots.inject('main', () => view.slots.register({
            name: 'main',
            key: 'improve-memory',
          }, Page));
        },
      });
    }

    return {
      inject: ['remote'],
      async apply(ctx) {
        await mount(ctx);
      },
    };
  },
});
