// The editor displays names, but its document and selection offsets use serialized IDs.
const referencePattern = /\[(node|group):([^\]\r\n]+)\]/g;

export function readReferenceText(root: Node): string {
  if (root.nodeType === 3) return root.textContent ?? '';
  if (root instanceof HTMLElement && root.dataset.reference) return root.dataset.reference;
  if (root.nodeName === 'BR') return '\n';
  return Array.from(root.childNodes).map((child, index) => {
    const line = child.nodeName === 'DIV' || child.nodeName === 'P';
    return `${line && index > 0 ? '\n' : ''}${readReferenceText(child)}`;
  }).join('');
}

export function referenceSelection(root: HTMLElement): { start:number; end:number } | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const offset = (container:Node, end:number) => {
    const prefix = document.createRange(); prefix.selectNodeContents(root); prefix.setEnd(container, end);
    return readReferenceText(prefix.cloneContents()).length;
  };
  return { start: offset(range.startContainer, range.startOffset), end: offset(range.endContainer, range.endOffset) };
}

export function setReferenceSelection(root: HTMLElement, start:number, end = start) {
  const point = (offset:number): [Node, number] => {
    for (const child of Array.from(root.childNodes)) {
      const length = readReferenceText(child).length;
      if (offset <= length) {
        if (child.nodeType === 3) return [child, offset];
        const index = Array.from(root.childNodes).indexOf(child);
        return [root, index + (offset > 0 ? 1 : 0)];
      }
      offset -= length;
    }
    return [root, root.childNodes.length];
  };
  const range = document.createRange(); range.setStart(...point(start)); range.setEnd(...point(end));
  const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
}

export function paintReferences(root:HTMLElement, value:string, label:(kind:'node'|'group', id:string)=>string) {
  const children: Node[] = [];
  let offset = 0;
  for (const match of value.matchAll(referencePattern)) {
    children.push(document.createTextNode(value.slice(offset, match.index)));
    const chip = document.createElement('span');
    chip.dataset.reference = match[0]; chip.contentEditable = 'false';
    chip.setAttribute('contenteditable', 'false');
    chip.textContent = label(match[1] as 'node'|'group', match[2]);
    chip.title = chip.textContent;
    chip.className = 'mx-0.5 inline rounded-md bg-cyan-400/20 px-1.5 py-0.5 text-[12px] font-semibold text-cyan-100 ring-1 ring-inset ring-cyan-300/25';
    children.push(chip); offset = match.index + match[0].length;
  }
  children.push(document.createTextNode(value.slice(offset)));
  root.replaceChildren(...children);
}

export function adjacentReference(value:string, offset:number, backwards:boolean) {
  return Array.from(value.matchAll(referencePattern)).find(match => backwards
    ? match.index + match[0].length === offset : match.index === offset);
}
