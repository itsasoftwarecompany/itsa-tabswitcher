// Turns *Control name* in the guide into italics. Chrome messages are plain text, so the marks stay in the string until the page is shown.
function italicizeControls(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    if (!text || !text.includes('*')) continue;
    const frag = document.createDocumentFragment();
    const marks = /\*([^*]+)\*/g;
    let last = 0;
    let match;
    let found = false;
    while ((match = marks.exec(text))) {
      found = true;
      if (match.index > last) frag.append(text.slice(last, match.index));
      const em = document.createElement('em');
      em.textContent = match[1];
      frag.append(em);
      last = match.index + match[0].length;
    }
    if (!found) continue;
    if (last < text.length) frag.append(text.slice(last));
    node.parentNode.replaceChild(frag, node);
  }
}

italicizeControls(document.querySelector('main'));
