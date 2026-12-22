import { useMemo } from 'react';
import { documentFormatForPath, type FileNode } from '@repo/shared';
import { relativeVaultPath } from '../html/assets';

interface Props {
  hrefs: string[];
  filePath: string;
  tree: FileNode[];
  onNavigate: (path: string) => void;
}

/** Only known vault files become controls. Use the actual path as the label,
 * never an author's markup, misleading link text, target or event handlers. */
export function HtmlLinksStrip({ hrefs, filePath, tree, onNavigate }: Props) {
  const links = useMemo(() => {
    const targets = new Set<string>();
    for (const href of hrefs) {
      const path = relativeVaultPath(href, filePath);
      if (path && documentFormatForPath(path)) targets.add(path);
    }
    if (!targets.size) return [];
    const files = new Set<string>();
    function visit(nodes: FileNode[]) {
      for (const node of nodes) {
        if (node.isDirectory) visit(node.children ?? []);
        else if (targets.has(node.path)) files.add(node.path);
      }
    }
    visit(tree);
    return Array.from(targets).filter((path) => files.has(path));
  }, [hrefs, filePath, tree]);

  if (!links.length) return null;
  return (
    <nav
      aria-label="Linked documents"
      className="html-pane__controls"
      style={{ maxHeight: '6rem', overflow: 'auto' }}
    >
      {links.map((path) => (
        <button key={path} type="button" className="toolbar-btn" onClick={() => onNavigate(path)}>
          <bdi>{path}</bdi>
        </button>
      ))}
    </nav>
  );
}
