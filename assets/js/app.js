const visualEditor = document.getElementById('visual-editor');
const htmlEditor = document.getElementById('html-editor');
const editorContainer = document.querySelector('.editor');
const statusBox = document.getElementById('status');

const toggleButton = document.getElementById('toggle-html');
const formatButton = document.getElementById('format');
const copyButton = document.getElementById('copy');
const clearButton = document.getElementById('clear');
const localizeButton = document.getElementById('localize-images');

const optionSelectors = {
    clearScripts: document.getElementById('opt-clear-scripts'),
    clearObjects: document.getElementById('opt-clear-objects'),
    clearAttributes: document.getElementById('opt-clear-attributes'),
    formatLines: document.getElementById('opt-format-lines'),
    cleanLinks: document.getElementById('opt-clean-links'),
    clearImages: document.getElementById('opt-clear-images'),
    clearTags: document.getElementById('opt-clear-tags')
};

let isSourceMode = false;

const allowedTags = new Set([
    'p', 'h1', 'h2', 'h3', 'img', 'table', 'thead', 'tbody', 'tfoot',
    'tr', 'th', 'td', 'caption', 'colgroup', 'col', 'ul', 'ol', 'li'
]);

function showStatus(message, type = 'info') {
    statusBox.textContent = message;
    statusBox.classList.remove('status--success', 'status--error');
    if (type === 'success') {
        statusBox.classList.add('status--success');
    } else if (type === 'error') {
        statusBox.classList.add('status--error');
    }
}

function syncEditors(html) {
    visualEditor.innerHTML = html;
    htmlEditor.value = html;
}

function getCurrentHtml() {
    return isSourceMode ? htmlEditor.value : visualEditor.innerHTML;
}

function setCurrentHtml(html) {
    syncEditors(html);
    if (isSourceMode) {
        htmlEditor.value = html;
    }
}

toggleButton.addEventListener('click', () => {
    if (!isSourceMode) {
        htmlEditor.value = prettifyHtml(visualEditor.innerHTML);
        editorContainer.classList.add('editor--source');
        toggleButton.textContent = '返回排版视图';
    } else {
        setCurrentHtml(htmlEditor.value);
        editorContainer.classList.remove('editor--source');
        toggleButton.textContent = 'HTML 源码';
    }
    isSourceMode = !isSourceMode;
});

formatButton.addEventListener('click', () => {
    const html = getCurrentHtml();
    const options = Object.fromEntries(
        Object.entries(optionSelectors).map(([key, checkbox]) => [key, checkbox.checked])
    );
    const formatted = formatHtml(html, options);
    setCurrentHtml(formatted);
    showStatus('排版完成，可继续编辑或复制。', 'success');
});

copyButton.addEventListener('click', async () => {
    const html = getCurrentHtml();
    try {
        await navigator.clipboard.writeText(html);
        showStatus('源码已复制到剪贴板。', 'success');
    } catch (error) {
        try {
            const textarea = document.createElement('textarea');
            textarea.value = html;
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            textarea.remove();
            showStatus('源码已复制到剪贴板。', 'success');
        } catch (err) {
            showStatus('复制失败，请手动复制。', 'error');
        }
    }
});

clearButton.addEventListener('click', () => {
    setCurrentHtml('');
    showStatus('内容已清空。', 'success');
});

localizeButton.addEventListener('click', async () => {
    const html = getCurrentHtml();
    const doc = createDocumentFromHtml(html);
    const images = Array.from(doc.querySelectorAll('img'));
    const externalImages = images
        .map(img => img.getAttribute('src') || '')
        .filter(src => /^https?:\/\//i.test(src) && !src.startsWith(window.location.origin));

    if (externalImages.length === 0) {
        showStatus('未检测到需要本地化的外链图片。', 'info');
        return;
    }

    showStatus(`正在本地化 ${externalImages.length} 张图片，请稍候…`);

    try {
        const response = await fetch('image_localizer.php', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ images: externalImages })
        });

        if (!response.ok) {
            throw new Error('网络请求失败');
        }

        const result = await response.json();
        if (!result.success) {
            throw new Error(result.message || '图片本地化失败');
        }

        const mapping = result.mapping || {};
        const updatedDoc = createDocumentFromHtml(html);
        Array.from(updatedDoc.querySelectorAll('img')).forEach(img => {
            const src = img.getAttribute('src');
            if (src && mapping[src]) {
                const absolute = new URL(mapping[src], window.location.origin).href;
                img.setAttribute('src', absolute);
                Array.from(img.attributes).forEach(attr => {
                    if (attr.name !== 'src') {
                        img.removeAttribute(attr.name);
                    }
                });
            }
        });

        const updatedHtml = cleanEmptyParagraphs(updatedDoc.body.innerHTML);
        setCurrentHtml(updatedHtml);
        showStatus('图片本地化完成，并已替换为站内链接。', 'success');
    } catch (error) {
        console.error(error);
        showStatus(`图片本地化失败：${error.message}`, 'error');
    }
});

function formatHtml(html, options) {
    const doc = createDocumentFromHtml(html);
    const container = doc.body;

    if (options.clearScripts) {
        removeElements(container, ['script', 'style', 'noscript']);
    }

    if (options.clearObjects) {
        removeElements(container, ['object', 'embed', 'iframe', 'video', 'audio', 'canvas']);
    }

    if (options.cleanLinks) {
        cleanLinks(container);
    }

    if (options.clearTags) {
        removeDisallowed(container);
    }

    if (options.clearImages) {
        removeElements(container, ['img']);
    }

    if (options.clearAttributes) {
        stripAttributes(container);
    }

    normalizeText(container);
    const processed = cleanEmptyParagraphs(container.innerHTML);
    return options.formatLines ? prettifyHtml(processed) : processed;
}

function createDocumentFromHtml(html) {
    const doc = document.implementation.createHTMLDocument('');
    doc.body.innerHTML = html || '';
    return doc;
}

function removeElements(root, selectors) {
    selectors.forEach(selector => {
        root.querySelectorAll(selector).forEach(node => node.remove());
    });
}

function cleanLinks(root) {
    Array.from(root.querySelectorAll('a')).forEach(anchor => {
        const fragment = document.createDocumentFragment();
        while (anchor.firstChild) {
            fragment.appendChild(anchor.firstChild);
        }
        anchor.replaceWith(fragment);
    });
}

function stripAttributes(root) {
    Array.from(root.querySelectorAll('*')).forEach(node => {
        const tag = node.tagName.toLowerCase();
        if (tag === 'img') {
            Array.from(node.attributes).forEach(attr => {
                if (attr.name !== 'src') {
                    node.removeAttribute(attr.name);
                }
            });
        } else if (allowedTags.has(tag)) {
            Array.from(node.attributes).forEach(attr => node.removeAttribute(attr.name));
        }
    });
}

function removeDisallowed(root) {
    Array.from(root.querySelectorAll('*')).forEach(node => {
        const tag = node.tagName.toLowerCase();
        if (!allowedTags.has(tag)) {
            unwrapNode(node);
        }
    });
}

function unwrapNode(node) {
    const fragment = document.createDocumentFragment();
    while (node.firstChild) {
        fragment.appendChild(node.firstChild);
    }
    node.replaceWith(fragment);
}

function normalizeText(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
        nodes.push(walker.currentNode);
    }
    nodes.forEach(textNode => {
        textNode.textContent = textNode.textContent.replace(/\u00a0/g, ' ');
    });

    root.querySelectorAll('p, h1, h2, h3, li, td, th, caption').forEach(node => {
        node.innerHTML = node.innerHTML.trim();
    });
}

function cleanEmptyParagraphs(html) {
    const doc = createDocumentFromHtml(html);
    doc.querySelectorAll('p').forEach(p => {
        const text = (p.textContent || '').replace(/\u00a0/g, '').trim();
        const hasMedia = p.querySelector('img, table');
        if (!text && !hasMedia) {
            p.remove();
        }
    });
    return doc.body.innerHTML;
}

function prettifyHtml(html) {
    const doc = createDocumentFromHtml(html);
    const lines = [];
    const indentWith = '  ';

    function serialize(node, depth = 0) {
        node.childNodes.forEach(child => {
            if (child.nodeType === Node.TEXT_NODE) {
                const text = child.textContent.trim();
                if (text) {
                    lines.push(indentWith.repeat(depth) + text);
                }
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                const tag = child.tagName.toLowerCase();
                const openTag = `<${tag}${serializeAttributes(child)}>`;
                const isSelfClosing = ['img', 'br', 'hr', 'col'].includes(tag);

                if (isSelfClosing) {
                    lines.push(indentWith.repeat(depth) + openTag);
                } else {
                    const hasChildren = child.childNodes.length > 0;
                    if (!hasChildren) {
                        lines.push(indentWith.repeat(depth) + `${openTag}</${tag}>`);
                    } else {
                        lines.push(indentWith.repeat(depth) + openTag);
                        serialize(child, depth + 1);
                        lines.push(indentWith.repeat(depth) + `</${tag}>`);
                    }
                }
            }
        });
    }

    function serializeAttributes(node) {
        if (!node.attributes || node.attributes.length === 0) {
            return '';
        }
        return Array.from(node.attributes)
            .map(attr => ` ${attr.name}="${attr.value}"`)
            .join('');
    }

    serialize(doc.body);
    return lines.join('\n');
}

window.addEventListener('load', () => {
    visualEditor.focus();
    showStatus('欢迎使用智能网页排版工具，粘贴内容后开始排版。');
});
