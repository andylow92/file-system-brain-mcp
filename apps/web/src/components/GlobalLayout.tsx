import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PropsWithChildren,
} from 'react';
import { documentFormatForPath, type FileNode } from '@repo/shared';
import type { LiveStatus } from '../hooks/useVaultEvents';
import { AuthSettingsDialog } from './AuthSettingsDialog';
import { FolderGallery } from './FolderGallery';
import {
  IconAlert,
  IconCheck,
  IconChevron,
  IconFile,
  IconFolder,
  IconHtml,
  IconMenu,
  IconNewFile,
  IconNewFolder,
  IconRename,
  IconSearch,
  IconSettings,
  IconShield,
  IconSidebar,
  IconTrash,
} from './icons';
import { ModalDialog } from './ModalDialog';
import { SettingsDialog } from './SettingsDialog';

const ROOT_DROP_KEY = '__root__';

/** The source stays read-only in the viewer. Tree operations are available. */
const HTML_READ_ONLY = 'HTML source is read-only in the viewer';

function isHtmlFile(node: FileNode | undefined): boolean {
  return Boolean(
    node && !node.isDirectory && (node.format ?? documentFormatForPath(node.path)) === 'html',
  );
}

interface GlobalLayoutProps extends PropsWithChildren {
  tree: FileNode[];
  treeLoading?: boolean;
  selectedFilePath?: string;
  galleryPath?: string;
  onSelectFolder?: (path?: string) => void;
  isDirty?: boolean;
  /** Live-connection state for the unobtrusive activity indicator. */
  liveStatus?: LiveStatus;
  onSelectFile: (path: string) => Promise<void> | void;
  onCreateFile: (path: string) => Promise<void>;
  onCreateFolder: (path: string) => Promise<void>;
  onRenamePath: (fromPath: string, toPath: string) => Promise<void>;
  onDeletePath: (path: string, recursive?: boolean) => Promise<void>;
  onSave: () => Promise<void>;
  /** Opens the search dialog. Without it, no search button is shown. */
  onOpenSearch?: () => void;
}

type ActionMode = 'newFile' | 'newFolder' | 'rename' | null;
type ToastType = 'success' | 'error' | 'info';

interface MoveValidation {
  ok: boolean;
  reason?: string;
}

interface FlatTreeNode {
  node: FileNode;
  depth: number;
}

function flattenTree(nodes: FileNode[], depth = 1): FlatTreeNode[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.children ? flattenTree(node.children, depth + 1) : []),
  ]);
}

// Sort each level: folders before files, then alphabetical (natural order
// so "file2" < "file10"). Applied recursively so nested children sort too.
function sortTree(nodes: FileNode[]): FileNode[] {
  return [...nodes]
    .sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) {
        return a.isDirectory ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    })
    .map((node) => (node.children ? { ...node, children: sortTree(node.children) } : node));
}

const DEFAULT_COLLAPSE_DEPTH = 3;

function getParentDirectoryPath(path: string): string | null {
  if (!path.includes('/')) {
    return null;
  }

  return path.split('/').slice(0, -1).join('/');
}

function readLocalStorageBool(key: string, fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) return fallback;
    return stored === 'true';
  } catch {
    return fallback;
  }
}

function readLocalStorageSet(key: string): Set<string> {
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      return new Set<string>(JSON.parse(stored) as string[]);
    }
  } catch {
    // ignore
  }
  return new Set<string>();
}

function writeLocalStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore — storage may be unavailable in some environments
  }
}

export function GlobalLayout({
  tree,
  children,
  treeLoading = false,
  selectedFilePath,
  galleryPath,
  onSelectFolder,
  isDirty = false,
  liveStatus,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenamePath,
  onDeletePath,
  onSave,
  onOpenSearch,
}: GlobalLayoutProps) {
  const [selectedPath, setSelectedPath] = useState(selectedFilePath ?? tree[0]?.path ?? '');
  const [mode, setMode] = useState<ActionMode>(null);
  const [inputValue, setInputValue] = useState('');
  const [validationMessage, setValidationMessage] = useState('');
  const [toasts, setToasts] = useState<Array<{ id: number; type: ToastType; message: string }>>([]);
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readLocalStorageBool('sidebarCollapsed', false),
  );
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() =>
    readLocalStorageSet('collapsedFolders'),
  );
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [pendingDeletePath, setPendingDeletePath] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [authSettingsOpen, setAuthSettingsOpen] = useState(false);
  const draggedPathRef = useRef<string | null>(null);
  const mobileSidebarTriggerRef = useRef<HTMLButtonElement | null>(null);

  const flatTree = useMemo(() => flattenTree(sortTree(tree)), [tree]);

  const visibleFlatTree = useMemo(() => {
    const query = filterQuery.trim().toLowerCase();
    if (!query) {
      return flatTree;
    }

    const visiblePaths = new Set<string>();
    flatTree.forEach(({ node }) => {
      if (node.name.toLowerCase().includes(query) || node.path.toLowerCase().includes(query)) {
        visiblePaths.add(node.path);
        let ancestor = getParentDirectoryPath(node.path);
        while (ancestor) {
          visiblePaths.add(ancestor);
          ancestor = getParentDirectoryPath(ancestor);
        }
      }
    });

    return flatTree.filter(({ node }) => visiblePaths.has(node.path));
  }, [flatTree, filterQuery]);

  const folderVisibleFlatTree = useMemo(() => {
    if (collapsedFolders.size === 0) return visibleFlatTree;
    return visibleFlatTree.filter(({ node }) => {
      const parts = node.path.split('/');
      for (let i = 1; i < parts.length; i++) {
        const ancestorPath = parts.slice(0, i).join('/');
        if (collapsedFolders.has(ancestorPath)) return false;
      }
      return true;
    });
  }, [visibleFlatTree, collapsedFolders]);

  const gallery = galleryPath ? findNode(galleryPath) : undefined;
  const displayedPath = gallery?.path ?? selectedFilePath;
  const breadcrumbs = displayedPath?.split('/').filter(Boolean) ?? [];

  const pendingDeleteNode = pendingDeletePath
    ? flatTree.find((entry) => entry.node.path === pendingDeletePath)?.node
    : null;

  function findNode(nodePath: string): FileNode | undefined {
    return flatTree.find((entry) => entry.node.path === nodePath)?.node;
  }

  // Resolve any tree node (folder OR file) to the directory that should
  // receive a drop. Folder -> itself. File -> its parent folder (or root).
  // This is what makes the entire tree a sensible drop surface: a user can
  // drop a sibling file onto a sibling file and the move lands in the
  // shared parent folder, instead of silently failing.
  function targetDirectoryFor(node: FileNode): string {
    return node.isDirectory ? node.path : (getParentDirectoryPath(node.path) ?? '');
  }

  function dropTargetKeyFor(node: FileNode): string {
    const dir = targetDirectoryFor(node);
    return dir === '' ? ROOT_DROP_KEY : dir;
  }

  function validateMove(sourcePath: string, targetDir: string): MoveValidation {
    const source = findNode(sourcePath);
    if (!source) {
      return { ok: false, reason: 'Could not find dragged item.' };
    }

    const currentParent = getParentDirectoryPath(sourcePath) ?? '';
    if (currentParent === targetDir) {
      return { ok: false, reason: 'Item is already in that folder.' };
    }

    if (source.isDirectory) {
      if (targetDir === source.path || targetDir.startsWith(`${source.path}/`)) {
        return { ok: false, reason: 'Cannot move a folder into itself.' };
      }
    }

    return { ok: true };
  }

  async function movePathTo(sourcePath: string, targetDir: string) {
    const source = findNode(sourcePath);
    if (!source) {
      showToast('error', 'Could not find the item to move. Try again.');
      return;
    }

    const toPath = targetDir ? `${targetDir}/${source.name}` : source.name;

    try {
      await onRenamePath(sourcePath, toPath);
      setSelectedPath(toPath);
      showToast('success', `Moved ${source.name} to ${targetDir || 'root'}.`);
    } catch (error: unknown) {
      showToast('error', error instanceof Error ? error.message : 'Move failed.');
    }
  }

  function resolveDraggedPath(
    event: DragEvent<HTMLElement> | DragEvent<HTMLDivElement> | DragEvent<HTMLUListElement>,
  ): string {
    return draggedPathRef.current ?? event.dataTransfer?.getData('text/plain') ?? '';
  }

  function isOwnDrag(
    event?: DragEvent<HTMLElement> | DragEvent<HTMLDivElement> | DragEvent<HTMLUListElement>,
  ): boolean {
    if (draggedPathRef.current) return true;
    if (!event) return false;
    return Boolean(event.dataTransfer?.getData('text/plain'));
  }

  function handleItemDragStart(event: DragEvent<HTMLElement>, nodePath: string) {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', nodePath);
    } catch {
      // Some browsers throw if setData is called after drag already started; ignore.
    }
    draggedPathRef.current = nodePath;
    setDraggedPath(nodePath);
  }

  function handleItemDragEnd() {
    draggedPathRef.current = null;
    setDraggedPath(null);
    setDropTargetKey(null);
  }

  function handleItemDragOver(event: DragEvent<HTMLElement>, node: FileNode) {
    if (!isOwnDrag(event)) {
      return;
    }

    // Always stop propagation when this is our own drag so the tree-level
    // safety-net handler doesn't see this event and override the row's
    // decision. The tree handler is only meant to catch drops in the gaps
    // between rows.
    event.stopPropagation();

    const sourcePath = resolveDraggedPath(event);
    if (!sourcePath) {
      return;
    }

    const targetDir = targetDirectoryFor(node);
    if (!validateMove(sourcePath, targetDir).ok) {
      return;
    }

    // preventDefault marks this element as a valid drop target so that
    // the subsequent drop event will fire. Without it the browser shows
    // a "no-drop" cursor and never delivers `drop`.
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    const nextKey = dropTargetKeyFor(node);
    setDropTargetKey((current) => (current === nextKey ? current : nextKey));
  }

  function handleItemDragLeave(event: DragEvent<HTMLElement>, node: FileNode) {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) {
      return;
    }
    const key = dropTargetKeyFor(node);
    setDropTargetKey((current) => (current === key ? null : current));
  }

  function handleItemDrop(event: DragEvent<HTMLElement>, node: FileNode) {
    event.preventDefault();
    // Stop propagation so the tree-level handler doesn't also process
    // the same drop (it would otherwise re-route to root).
    event.stopPropagation();

    const sourcePath = draggedPathRef.current ?? event.dataTransfer?.getData('text/plain') ?? '';
    setDropTargetKey(null);
    draggedPathRef.current = null;
    setDraggedPath(null);

    if (!sourcePath) {
      showToast('error', 'Could not determine dragged item. Try again.');
      return;
    }

    const targetDir = targetDirectoryFor(node);
    const validation = validateMove(sourcePath, targetDir);
    if (!validation.ok) {
      showToast(
        validation.reason === 'Item is already in that folder.' ? 'info' : 'error',
        validation.reason ?? 'Move failed.',
      );
      return;
    }
    void movePathTo(sourcePath, targetDir);
  }

  function handleRootDragOver(event: DragEvent<HTMLDivElement>) {
    if (!isOwnDrag(event)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    setDropTargetKey((current) => (current === ROOT_DROP_KEY ? current : ROOT_DROP_KEY));
  }

  function handleRootDragLeave() {
    setDropTargetKey((current) => (current === ROOT_DROP_KEY ? null : current));
  }

  function handleRootDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const sourcePath = draggedPathRef.current ?? event.dataTransfer?.getData('text/plain') ?? '';
    setDropTargetKey(null);
    draggedPathRef.current = null;
    setDraggedPath(null);
    if (!sourcePath) {
      showToast('error', 'Could not determine dragged item. Try again.');
      return;
    }
    const validation = validateMove(sourcePath, '');
    if (!validation.ok) {
      showToast(
        validation.reason === 'Item is already in that folder.' ? 'info' : 'error',
        validation.reason ?? 'Move failed.',
      );
      return;
    }
    void movePathTo(sourcePath, '');
  }

  // Safety net: drops that land in the gap between rows (or anywhere
  // inside the tree but not on a row) bubble up to the <ul>. Without
  // this handler, dragover on those gaps would not preventDefault and
  // the drop event would never fire — the user would see no feedback.
  // We treat such drops as "drop into root", matching the Finder/VSCode
  // convention for the empty area of a list.
  function handleTreeDragOver(event: DragEvent<HTMLUListElement>) {
    if (!isOwnDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  }

  function handleTreeDrop(event: DragEvent<HTMLUListElement>) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const sourcePath = draggedPathRef.current ?? event.dataTransfer?.getData('text/plain') ?? '';
    setDropTargetKey(null);
    draggedPathRef.current = null;
    setDraggedPath(null);
    if (!sourcePath) return;
    const validation = validateMove(sourcePath, '');
    if (!validation.ok) {
      if (validation.reason !== 'Item is already in that folder.') {
        showToast('error', validation.reason ?? 'Move failed.');
      }
      return;
    }
    void movePathTo(sourcePath, '');
  }

  function toggleFolder(path: string) {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      writeLocalStorage('collapsedFolders', JSON.stringify([...next]));
      return next;
    });
  }

  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      writeLocalStorage('sidebarCollapsed', String(next));
      return next;
    });
  }

  function openMobileSidebar() {
    setIsMobileSidebarOpen(true);
  }

  function closeMobileSidebar() {
    setIsMobileSidebarOpen(false);
    mobileSidebarTriggerRef.current?.focus();
  }

  useEffect(() => {
    // The main panel scrolls with the page. A different folder starts at its first row.
    if (galleryPath && window.scrollY > 0) window.scrollTo(0, 0);
  }, [galleryPath]);

  useEffect(() => {
    if (displayedPath) {
      setSelectedPath(displayedPath);
    }
  }, [displayedPath]);

  useEffect(() => {
    if (!tree.length) {
      setSelectedPath('');
      return;
    }

    const exists = flatTree.some((entry) => entry.node.path === selectedPath);
    if (!exists) {
      const fallback =
        flatTree.find((entry) => !entry.node.isDirectory)?.node.path ?? flatTree[0]?.node.path;
      setSelectedPath(fallback ?? '');
    }
  }, [flatTree, selectedPath, tree.length]);

  // First-load default: collapse folders at depth >= DEFAULT_COLLAPSE_DEPTH
  // so a freshly opened deep workspace stays scannable. Skipped if the user
  // already has a saved collapsedFolders preference.
  const hasInitializedDefaultCollapse = useRef(false);
  useEffect(() => {
    if (hasInitializedDefaultCollapse.current) return;
    if (!tree.length) return;

    let alreadySaved = false;
    try {
      alreadySaved = localStorage.getItem('collapsedFolders') !== null;
    } catch {
      alreadySaved = true; // can't read — don't touch anything
    }
    hasInitializedDefaultCollapse.current = true;
    if (alreadySaved) return;

    const deepFolders = flatTree
      .filter(({ node, depth }) => node.isDirectory && depth >= DEFAULT_COLLAPSE_DEPTH)
      .map(({ node }) => node.path);

    if (!deepFolders.length) return;

    const next = new Set(deepFolders);
    setCollapsedFolders(next);
    writeLocalStorage('collapsedFolders', JSON.stringify([...next]));
  }, [tree.length, flatTree]);

  useEffect(() => {
    if (!toasts.length) {
      return;
    }

    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.slice(1));
    }, 6000);

    return () => window.clearTimeout(timer);
  }, [toasts]);

  useEffect(() => {
    if (!isMobileSidebarOpen) {
      return;
    }

    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileSidebar();
      }
    };

    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [isMobileSidebarOpen]);

  function showToast(type: ToastType, message: string) {
    setToasts((prev) => [...prev, { id: Date.now() + prev.length, type, message }]);
  }

  async function selectNode(path: string) {
    setSelectedPath(path);
    const target = flatTree.find((entry) => entry.node.path === path)?.node;
    if (target?.isDirectory) {
      toggleFolder(path);
      onSelectFolder?.(path);
      setIsMobileSidebarOpen(false);
    } else if (target) {
      await onSelectFile(path);
      setIsMobileSidebarOpen(false);
    }
  }

  function validateInput(): boolean {
    if (!inputValue.trim()) {
      setValidationMessage('Name is required.');
      showToast('error', 'Please provide a name first.');
      return false;
    }

    if (!/^[\w.-]+$/.test(inputValue.trim())) {
      setValidationMessage('Use letters, numbers, dot, dash, or underscore only.');
      return false;
    }

    setValidationMessage('');
    return true;
  }

  async function submitCurrentMode() {
    if (!mode || !validateInput()) {
      return;
    }

    const selectedNode = flatTree.find((entry) => entry.node.path === selectedPath)?.node;
    const cleanName = inputValue.trim();

    try {
      if (mode === 'rename') {
        if (!selectedNode) {
          setValidationMessage('Select a file or folder to rename.');
          return;
        }

        const parentPath = getParentDirectoryPath(selectedNode.path);
        const nextPath = parentPath ? `${parentPath}/${cleanName}` : cleanName;

        await onRenamePath(selectedNode.path, nextPath);
        setSelectedPath(nextPath);

        if (!selectedNode.isDirectory) {
          await onSelectFile(nextPath);
        }

        showToast('success', `Renamed to ${cleanName}.`);
      }

      if (mode === 'newFile' || mode === 'newFolder') {
        const parentPath = selectedNode?.isDirectory
          ? selectedNode.path
          : selectedNode
            ? getParentDirectoryPath(selectedNode.path)
            : null;

        const newPath = parentPath ? `${parentPath}/${cleanName}` : cleanName;

        if (mode === 'newFolder') {
          await onCreateFolder(newPath);
        } else {
          await onCreateFile(newPath);
        }

        setSelectedPath(newPath);

        if (mode === 'newFile') {
          await onSelectFile(newPath);
          setIsMobileSidebarOpen(false);
        }

        showToast('success', `${mode === 'newFolder' ? 'Folder' : 'File'} created.`);
      }

      setMode(null);
      setInputValue('');
    } catch (error: unknown) {
      showToast('error', error instanceof Error ? error.message : 'Action failed.');
    }
  }

  function handleDelete() {
    if (!selectedPath) {
      showToast('error', 'Select a file or folder before deleting.');
      return;
    }

    const selectedNode = flatTree.find((entry) => entry.node.path === selectedPath)?.node;
    if (!selectedNode) {
      return;
    }

    setPendingDeletePath(selectedNode.path);
  }

  async function confirmDelete() {
    if (!pendingDeletePath) {
      return;
    }

    const selectedNode = flatTree.find((entry) => entry.node.path === pendingDeletePath)?.node;
    if (!selectedNode) {
      setPendingDeletePath(null);
      return;
    }

    try {
      await onDeletePath(pendingDeletePath, selectedNode.isDirectory);
      showToast('success', `${selectedNode.name} deleted.`);
      setPendingDeletePath(null);
    } catch (error: unknown) {
      showToast('error', error instanceof Error ? error.message : 'Delete failed.');
    }
  }

  function onTreeKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (!folderVisibleFlatTree.length) {
      return;
    }

    const currentIndex = folderVisibleFlatTree.findIndex(
      (entry) => entry.node.path === selectedPath,
    );
    const currentNode = folderVisibleFlatTree[currentIndex]?.node;

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (currentNode?.isDirectory && collapsedFolders.has(currentNode.path)) {
        toggleFolder(currentNode.path);
      }
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (currentNode?.isDirectory && !collapsedFolders.has(currentNode.path)) {
        toggleFolder(currentNode.path);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next =
        folderVisibleFlatTree[Math.min(currentIndex + 1, folderVisibleFlatTree.length - 1)]?.node
          .path;
      if (next) {
        void selectNode(next);
      }
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      const next = folderVisibleFlatTree[Math.max(currentIndex - 1, 0)]?.node.path;
      if (next) {
        void selectNode(next);
      }
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (selectedPath) {
        void selectNode(selectedPath);
      }
    }
  }

  async function handleTopSave() {
    try {
      await onSave();
      showToast('success', 'File saved.');
    } catch (error: unknown) {
      showToast('error', error instanceof Error ? error.message : 'Save failed.');
    }
  }

  const hasSelection = !!selectedPath;
  // The phone drawer always shows the files, even if the desktop rail is collapsed.
  const showSidebarContents = !sidebarCollapsed || isMobileSidebarOpen;
  const sidebarToggleLabel = isMobileSidebarOpen
    ? 'Close files'
    : sidebarCollapsed
      ? 'Expand sidebar'
      : 'Collapse sidebar';
  const openFileIsHtml = selectedFilePath
    ? documentFormatForPath(selectedFilePath) === 'html'
    : false;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left-group">
          <button
            ref={mobileSidebarTriggerRef}
            type="button"
            className="icon-btn mobile-sidebar-trigger"
            onClick={openMobileSidebar}
            aria-label="Open sidebar"
            aria-expanded={isMobileSidebarOpen}
            aria-controls="app-sidebar"
          >
            <IconMenu />
          </button>
          <div className="brand">
            <img src="/favicon.svg" alt="" className="brand-mark" />
            <span className="brand-wordmark">fsbrain</span>
          </div>
        </div>
        <nav
          className="breadcrumbs"
          aria-label={gallery ? 'Current folder' : 'Current file'}
          title={displayedPath}
        >
          {breadcrumbs.length === 0 ? (
            <span className="breadcrumb-empty">No file selected</span>
          ) : (
            breadcrumbs.map((segment, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <span key={`${segment}-${index}`} className="breadcrumb-group">
                  <span className={isLast ? 'breadcrumb current' : 'breadcrumb'}>{segment}</span>
                  {!isLast ? (
                    <span className="breadcrumb-sep" aria-hidden="true">
                      <IconChevron />
                    </span>
                  ) : null}
                </span>
              );
            })
          )}
        </nav>
        <div className="topbar-actions">
          {liveStatus ? (
            <span
              className={`live-indicator live-indicator--${liveStatus}`}
              title={
                liveStatus === 'live'
                  ? 'Live — reflecting vault changes in real time'
                  : liveStatus === 'reconnecting'
                    ? 'Connection dropped — reconnecting…'
                    : 'Connecting to live updates…'
              }
              aria-live="polite"
            >
              <span className="live-indicator__dot" aria-hidden="true" />
              <span className="live-indicator__label">
                {liveStatus === 'reconnecting' ? 'Reconnecting' : 'Live'}
              </span>
            </span>
          ) : null}
          <button
            type="button"
            className="icon-btn"
            onClick={() => setAuthSettingsOpen(true)}
            aria-label="Vault access settings"
            title="Vault access (SPIFFE auth)"
          >
            <IconShield />
          </button>
          {openFileIsHtml ? (
            <span className="topbar-status is-readonly" title={HTML_READ_ONLY}>
              Read-only
            </span>
          ) : (
            <span className={isDirty ? 'topbar-status is-dirty' : 'topbar-status'}>
              {isDirty ? 'Unsaved' : 'Saved'}
            </span>
          )}
          {/* Labeled on purpose: a bare 16px muted glyph read as decoration and
              was missed entirely. */}
          <button
            type="button"
            className="topbar-settings"
            onClick={() => setShowSettings(true)}
            title="Settings — AI formatting"
            aria-label="Settings"
            aria-haspopup="dialog"
            aria-expanded={showSettings}
          >
            <IconSettings />
            <span className="topbar-settings__label">Settings</span>
          </button>
          <button
            type="button"
            className="save-button"
            onClick={() => void handleTopSave()}
            disabled={!isDirty || openFileIsHtml}
            title={openFileIsHtml ? HTML_READ_ONLY : 'Save (⌘S)'}
          >
            Save
            <kbd className="save-kbd" aria-hidden="true">
              ⌘S
            </kbd>
          </button>
        </div>
      </header>

      <SettingsDialog open={showSettings} onClose={() => setShowSettings(false)} />

      <div className={sidebarCollapsed ? 'layout layout--sidebar-collapsed' : 'layout'}>
        <aside
          id="app-sidebar"
          className={[
            sidebarCollapsed ? 'left-panel left-panel--collapsed' : 'left-panel',
            isMobileSidebarOpen ? 'left-panel--mobile-open' : '',
          ]
            .join(' ')
            .trim()}
        >
          <div className="sidebar-head">
            {showSidebarContents && <h2>Files</h2>}
            {onOpenSearch ? (
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setIsMobileSidebarOpen(false);
                  onOpenSearch();
                }}
                title="Search notes (Ctrl/⌘ K)"
                aria-label="Search notes"
              >
                <IconSearch />
              </button>
            ) : null}
            <button
              type="button"
              className="icon-btn sidebar-collapse-btn"
              onClick={isMobileSidebarOpen ? closeMobileSidebar : toggleSidebar}
              title={sidebarToggleLabel}
              aria-label={sidebarToggleLabel}
            >
              <IconSidebar />
            </button>
          </div>

          {showSidebarContents && (
            <div className="sidebar-quick-actions" role="toolbar" aria-label="File actions">
              <button
                type="button"
                className="action-btn"
                onClick={() => setMode('newFile')}
                title="New file"
                aria-label="New file"
              >
                <IconNewFile />
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => setMode('newFolder')}
                title="New folder"
                aria-label="New folder"
              >
                <IconNewFolder />
              </button>
              <button
                type="button"
                className="action-btn"
                onClick={() => setMode('rename')}
                disabled={!hasSelection}
                title="Rename"
                aria-label="Rename"
              >
                <IconRename />
              </button>
              <button
                type="button"
                className="action-btn action-btn-danger"
                onClick={handleDelete}
                disabled={!hasSelection}
                title="Delete"
                aria-label="Delete"
              >
                <IconTrash />
              </button>
            </div>
          )}

          {showSidebarContents && (
            <>
              <div className="filter-wrapper">
                <span className="filter-icon" aria-hidden="true">
                  <IconSearch />
                </span>
                <input
                  type="search"
                  className="filter-input"
                  placeholder="Filter files"
                  value={filterQuery}
                  onChange={(event) => setFilterQuery(event.target.value)}
                  aria-label="Filter files"
                />
              </div>

              {mode ? (
                <div className="inline-form">
                  <label htmlFor="name-input">{mode === 'rename' ? 'New name' : 'Name'}</label>
                  <input
                    id="name-input"
                    value={inputValue}
                    autoFocus
                    onChange={(event) => setInputValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void submitCurrentMode();
                      } else if (event.key === 'Escape') {
                        setMode(null);
                        setInputValue('');
                        setValidationMessage('');
                      }
                    }}
                    placeholder={
                      mode === 'newFile'
                        ? 'README.md'
                        : mode === 'newFolder'
                          ? 'docs'
                          : 'new-name.md'
                    }
                  />
                  {validationMessage ? <p className="validation-msg">{validationMessage}</p> : null}
                  <div className="inline-form-actions">
                    <button
                      type="button"
                      className="save-button"
                      onClick={() => void submitCurrentMode()}
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => {
                        setMode(null);
                        setInputValue('');
                        setValidationMessage('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}

              {treeLoading ? (
                <p className="loading-text is-loading" aria-live="polite">
                  Loading files...
                </p>
              ) : !tree.length ? (
                <section className="onboarding-panel" aria-label="Onboarding hints">
                  <h3>Your workspace is empty</h3>
                  <p>Create your first markdown file or folder to get started.</p>
                  <ul>
                    <li>
                      Use <kbd>New file</kbd> to create a file
                    </li>
                    <li>
                      Use <kbd>New folder</kbd> to add a folder
                    </li>
                    <li>Try names like README.md, notes.md, docs</li>
                  </ul>
                </section>
              ) : (
                <>
                  {draggedPath && validateMove(draggedPath, '').ok ? (
                    <div
                      className={
                        dropTargetKey === ROOT_DROP_KEY ? 'root-drop drop-target' : 'root-drop'
                      }
                      onDragOver={handleRootDragOver}
                      onDragLeave={handleRootDragLeave}
                      onDrop={handleRootDrop}
                      aria-label="Move to repository root"
                    >
                      Drop here to move to root
                    </div>
                  ) : null}
                  {folderVisibleFlatTree.length === 0 ? (
                    <p className="loading-text">No matches for "{filterQuery}".</p>
                  ) : (
                    <ul
                      className="tree"
                      role="tree"
                      aria-label="Repository file tree"
                      onKeyDown={onTreeKeyDown}
                      onDragOver={handleTreeDragOver}
                      onDrop={handleTreeDrop}
                    >
                      {folderVisibleFlatTree.map(({ node, depth }) => {
                        const classes = ['tree-item'];
                        classes.push(node.isDirectory ? 'tree-item-folder' : 'tree-item-file');
                        if (selectedPath === node.path) classes.push('selected');
                        if (draggedPath === node.path) classes.push('dragging');
                        const itemDropTargetKey = dropTargetKeyFor(node);
                        const isDropTarget =
                          dropTargetKey === itemDropTargetKey &&
                          draggedPath !== null &&
                          draggedPath !== node.path;
                        if (isDropTarget) {
                          classes.push('drop-target');
                        }

                        const isExpanded = node.isDirectory && !collapsedFolders.has(node.path);
                        const isHtml = isHtmlFile(node);

                        const kind = node.isDirectory ? 'folder' : isHtml ? 'html' : 'file';

                        return (
                          <li key={node.path} className={classes.join(' ')}>
                            <div
                              role="treeitem"
                              aria-level={depth}
                              aria-selected={selectedPath === node.path}
                              aria-expanded={node.isDirectory ? isExpanded : undefined}
                              tabIndex={selectedPath === node.path ? 0 : -1}
                              className="tree-item-row"
                              style={{ paddingLeft: `${(depth - 1) * 16 + 12}px` }}
                              draggable
                              onDragStart={(event) => handleItemDragStart(event, node.path)}
                              onDragEnd={handleItemDragEnd}
                              onDragEnter={(event) => handleItemDragOver(event, node)}
                              onDragOver={(event) => handleItemDragOver(event, node)}
                              onDragLeave={(event) => handleItemDragLeave(event, node)}
                              onDrop={(event) => handleItemDrop(event, node)}
                              onClick={() => void selectNode(node.path)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  void selectNode(node.path);
                                }
                              }}
                              data-path={node.path}
                              data-kind={node.isDirectory ? 'directory' : 'file'}
                              data-format={isHtml ? 'html' : undefined}
                            >
                              <span
                                className="tree-drag-handle"
                                aria-hidden="true"
                                title={`Drag ${node.name}`}
                              >
                                <svg viewBox="0 0 16 16" aria-hidden="true">
                                  <circle cx="6" cy="4" r="1" fill="currentColor" />
                                  <circle cx="10" cy="4" r="1" fill="currentColor" />
                                  <circle cx="6" cy="8" r="1" fill="currentColor" />
                                  <circle cx="10" cy="8" r="1" fill="currentColor" />
                                  <circle cx="6" cy="12" r="1" fill="currentColor" />
                                  <circle cx="10" cy="12" r="1" fill="currentColor" />
                                </svg>
                              </span>
                              {/* Files keep the empty slot, so siblings line up and children
                                  always sit to the right of their folder. */}
                              <span className="tree-chevron" aria-hidden="true">
                                {node.isDirectory ? <IconChevron /> : null}
                              </span>
                              <span className={`tree-icon tree-icon-${kind}`} aria-hidden="true">
                                {node.isDirectory ? (
                                  <IconFolder />
                                ) : isHtml ? (
                                  <IconHtml />
                                ) : (
                                  <IconFile />
                                )}
                              </span>
                              <span className="tree-label">{node.name}</span>
                              {isHtml ? (
                                <span className="tree-badge" title="HTML document">
                                  HTML
                                </span>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}
            </>
          )}
        </aside>
        {isMobileSidebarOpen ? (
          <button
            type="button"
            className="sidebar-backdrop"
            aria-label="Close sidebar"
            onClick={closeMobileSidebar}
          />
        ) : null}
        <main className="right-panel">
          {gallery?.isDirectory ? (
            <FolderGallery
              key={gallery.path}
              folder={gallery}
              onOpen={onSelectFile}
              onClose={() => onSelectFolder?.()}
            />
          ) : (
            children
          )}
        </main>
      </div>

      <div className="toast-stack" aria-live="polite" aria-label="Notifications">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={
              toast.type === 'success'
                ? 'toast success'
                : toast.type === 'info'
                  ? 'toast info'
                  : 'toast error'
            }
          >
            <span className="toast-icon" aria-hidden="true">
              {toast.type === 'success' ? <IconCheck /> : <IconAlert />}
            </span>
            <span>{toast.message}</span>
          </div>
        ))}
      </div>

      <AuthSettingsDialog open={authSettingsOpen} onClose={() => setAuthSettingsOpen(false)} />

      <ModalDialog
        open={Boolean(pendingDeleteNode)}
        title="Delete item"
        description={
          pendingDeleteNode
            ? `Delete ${pendingDeleteNode.name}? You can restore it from the Activity tab for 30 days.`
            : ''
        }
        variant="destructive"
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={() => void confirmDelete()}
        onClose={() => setPendingDeletePath(null)}
      />
    </div>
  );
}
