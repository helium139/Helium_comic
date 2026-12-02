import assert from 'node:assert/strict';
import test from 'node:test';
import {installDevToolsNotice, isInspectorShortcut} from '../assets/js/devtools-notice.mjs';

test('warning matches only supported inspector shortcuts and leaves IME alone', () => {
    for (const key of ['I', 'J', 'C']) {
        assert.equal(isInspectorShortcut({key, ctrlKey: true, shiftKey: true}), true);
        assert.equal(isInspectorShortcut({key, metaKey: true, altKey: true}), true);
    }
    assert.equal(isInspectorShortcut({key: 'F12'}), true);
    assert.equal(isInspectorShortcut({key: 'F11'}), false);
    assert.equal(isInspectorShortcut({key: 'c', ctrlKey: true}), false);
    assert.equal(isInspectorShortcut({key: 'F12', isComposing: true}), false);
});

test('one dismissible three-second notice on public pages, no CMS listener', () => {
    let node, listener, expire, prevented = 0;
    const createElement = () => ({
        children: [],
        append(...children) { this.children.push(...children); },
        setAttribute() {},
        addEventListener(type, handler) { this[type] = handler; },
        remove() { node = null; },
    });
    const doc = {createElement, head: createElement(), body: {append(value) { node = value; }}};
    const win = {
        location: {pathname: '/admin/manga/'},
        addEventListener(type, handler) { listener = handler; },
        setTimeout(handler, delay) { assert.equal(delay, 3000); expire = handler; return 1; },
        clearTimeout() {},
    };
    installDevToolsNotice(win, doc);
    assert.equal(listener, undefined);
    win.location.pathname = '/manga/demo/chapter/1/';
    installDevToolsNotice(win, doc);
    const event = {key: 'F12', cancelable: true, preventDefault() { prevented++; }};
    listener(event);
    const first = node;
    assert.equal(first.children[1].children[0].textContent, 'Cảnh báo bảo mật');
    listener(event);
    assert.equal(node, first);
    assert.equal(prevented, 2);
    expire();
    assert.equal(node, null);
    listener(event);
    node.children[2].click();
    assert.equal(node, null);
    assert.equal(doc.head.children.length, 1);
});
