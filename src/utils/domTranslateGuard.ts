/**
 * Guards React's DOM reconciliation against crashes caused by browser
 * auto-translation (e.g., Chrome Mobile Translate / Safari Translate) and
 * third-party extensions that wrap or replace text nodes with <font> elements.
 *
 * Without this guard, React throws:
 * "NotFoundError: Failed to execute 'removeChild' on 'Node': The node to be
 *  removed is not a child of this node."
 */
export function installDomTranslateGuard(): void {
  if (typeof Node === 'undefined' || !Node.prototype) return;

  const proto = Node.prototype as Node & { __qvTranslateGuardInstalled?: boolean };
  if (proto.__qvTranslateGuardInstalled) return;
  proto.__qvTranslateGuardInstalled = true;

  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function patchedRemoveChild<T extends Node>(child: T): T {
    if (!child) return child;
    if (child.parentNode !== this) {
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function patchedInsertBefore<T extends Node>(
    newNode: T,
    referenceNode: Node | null
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return this.appendChild(newNode) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };

  const originalReplaceChild = Node.prototype.replaceChild;
  Node.prototype.replaceChild = function patchedReplaceChild<T extends Node>(
    newChild: Node,
    oldChild: T
  ): T {
    if (!oldChild || oldChild.parentNode !== this) {
      return oldChild;
    }
    return originalReplaceChild.call(this, newChild, oldChild) as T;
  };
}
