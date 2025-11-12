const visualEditor = document.getElementById('visual-editor');
const htmlEditor = document.getElementById('html-editor');
const editorContainer = document.querySelector('.editor');
const statusBox = document.getElementById('status');

const toggleButton = document.getElementById('toggle-html');
const formatButton = document.getElementById('format');
const copyButton = document.getElementById('copy');
const clearButton = document.getElementById('clear');
const localizeButton = document.getElementById('localize-images');

const postTitleInput = document.getElementById('post-title');
const postTagsInput = document.getElementById('post-tags');
const publishButton = document.getElementById('publish-draft');
const siteSelect = document.getElementById('wp-site-select');
const categorySelect = document.getElementById('wp-category-select');
const refreshCategoriesButton = document.getElementById('refresh-categories');
const configForm = document.getElementById('wp-config-form');
const accountList = document.getElementById('wp-account-list');
const configNameInput = document.getElementById('config-name');
const configUrlInput = document.getElementById('config-url');
const configUsernameInput = document.getElementById('config-username');
const configPasswordInput = document.getElementById('config-password');

const optionSelectors = {
    clearScripts: document.getElementById('opt-clear-scripts'),
    clearObjects: document.getElementById('opt-clear-objects'),
    clearAttributes: document.getElementById('opt-clear-attributes'),
    formatLines: document.getElementById('opt-format-lines'),
    cleanLinks: document.getElementById('opt-clean-links'),
    clearImages: document.getElementById('opt-clear-images'),
    clearTags: document.getElementById('opt-clear-tags')
};

const WP_STORAGE_KEY = 'wpPublisherAccounts';
let wpAccounts = [];
const categoryCache = new Map();

let isSourceMode = false;

const allowedTags = new Set([
    'p', 'h1', 'h2', 'h3', 'img', 'table', 'thead', 'tbody', 'tfoot',
    'tr', 'th', 'td', 'caption', 'colgroup', 'col', 'ul', 'ol', 'li'
]);

initWordPressIntegration();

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

function initWordPressIntegration() {
    if (
        !configForm ||
        !siteSelect ||
        !publishButton ||
        !refreshCategoriesButton ||
        !accountList
    ) {
        return;
    }

    wpAccounts = loadAccounts();
    renderAccountSection();

    configForm.addEventListener('submit', event => {
        event.preventDefault();
        const account = collectAccountFromForm();
        if (!account) {
            return;
        }

        wpAccounts.push(account);
        saveAccounts();
        configForm.reset();
        renderAccountSection();
        showStatus('站点配置已保存。', 'success');
    });

    accountList.addEventListener('click', event => {
        const button = event.target instanceof Element
            ? event.target.closest('button[data-action]')
            : null;

        if (!button) {
            return;
        }

        const accountId = button.dataset.accountId;

        if (button.dataset.action === 'delete-account' && accountId) {
            deleteAccount(accountId);
        }
    });

    siteSelect.addEventListener('change', () => {
        refreshCategoriesButton.disabled = !siteSelect.value;
        updatePublishControlsState();
        handleSiteSelection(false, { notify: false });
    });

    refreshCategoriesButton.addEventListener('click', () => {
        if (!siteSelect.value) {
            showStatus('请选择要刷新分类的站点。', 'error');
            return;
        }

        handleSiteSelection(true, { notify: true });
    });

    publishButton.addEventListener('click', publishDraftToWordPress);
    updatePublishControlsState();
}

function collectAccountFromForm() {
    const name = (configNameInput?.value || '').trim();
    const url = (configUrlInput?.value || '').trim();
    const username = (configUsernameInput?.value || '').trim();
    const password = configPasswordInput?.value || '';

    if (!name || !url || !username || !password) {
        showStatus('请完整填写站点配置信息。', 'error');
        return null;
    }

    if (!/^https?:\/\//i.test(url)) {
        showStatus('请输入以 http 或 https 开头的站点地址。', 'error');
        return null;
    }

    const normalizedUrl = normalizeUrl(url);

    if (wpAccounts.some(account => account.url === normalizedUrl)) {
        showStatus('该站点已配置，请勿重复添加。', 'error');
        return null;
    }

    return {
        id: createAccountId(),
        name,
        url: normalizedUrl,
        username,
        password
    };
}

function createAccountId() {
    return `acc_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function normalizeUrl(url) {
    return url.replace(/\/+$/, '');
}

function renderAccountSection() {
    renderSiteOptions();
    renderAccountList();
    updatePublishControlsState();
    if (siteSelect && siteSelect.value) {
        handleSiteSelection(false, { notify: false });
    }
}

function renderSiteOptions() {
    if (!siteSelect) {
        return;
    }

    const previousValue = siteSelect.value;
    const options = wpAccounts
        .map(account => `<option value="${account.id}">${account.name}</option>`)
        .join('');

    siteSelect.innerHTML = `<option value="">请选择已配置的站点</option>${options}`;

    if (previousValue && wpAccounts.some(account => account.id === previousValue)) {
        siteSelect.value = previousValue;
    } else {
        siteSelect.value = '';
        populateCategorySelect([]);
    }
}

function renderAccountList() {
    if (!accountList) {
        return;
    }

    if (wpAccounts.length === 0) {
        accountList.innerHTML = '<p class="account-list__empty">尚未配置站点。</p>';
        return;
    }

    accountList.innerHTML = wpAccounts
        .map(account => {
            const safeName = escapeHtml(account.name);
            const safeUrl = escapeHtml(account.url);
            return `
                <div class="account-card" data-account-id="${account.id}">
                    <div class="account-card__meta">
                        <span class="account-card__name">${safeName}</span>
                        <span class="account-card__url">${safeUrl}</span>
                    </div>
                    <div class="account-card__actions">
                        <button type="button" class="btn btn--danger" data-action="delete-account" data-account-id="${account.id}">移除</button>
                    </div>
                </div>
            `;
        })
        .join('');
}

function deleteAccount(accountId) {
    wpAccounts = wpAccounts.filter(account => account.id !== accountId);
    categoryCache.delete(accountId);
    saveAccounts();
    renderAccountSection();
    showStatus('已移除站点配置。', 'success');
}

function loadAccounts() {
    try {
        const stored = localStorage.getItem(WP_STORAGE_KEY);
        if (!stored) {
            return [];
        }
        const parsed = JSON.parse(stored);
        if (!Array.isArray(parsed)) {
            return [];
        }
        return parsed
            .filter(account =>
                account && account.id && account.name && account.url && account.username && account.password
            )
            .map(account => ({
                ...account,
                url: normalizeUrl(String(account.url))
            }));
    } catch (error) {
        console.warn('无法读取站点配置：', error);
        return [];
    }
}

function saveAccounts() {
    try {
        localStorage.setItem(WP_STORAGE_KEY, JSON.stringify(wpAccounts));
    } catch (error) {
        console.warn('无法保存站点配置：', error);
        showStatus('保存站点配置时出现问题，请检查浏览器权限。', 'error');
    }
}

function updatePublishControlsState() {
    if (!siteSelect || !publishButton || !refreshCategoriesButton) {
        return;
    }

    const hasAccounts = wpAccounts.length > 0;
    siteSelect.disabled = !hasAccounts;
    publishButton.disabled = !hasAccounts || !siteSelect.value;
    refreshCategoriesButton.disabled = !hasAccounts || !siteSelect.value;

    if (!hasAccounts) {
        populateCategorySelect([]);
    }
}

function populateCategorySelect(categories) {
    if (!categorySelect) {
        return;
    }

    const previousValue = categorySelect.value;
    categorySelect.innerHTML = '<option value="">请选择分类（可选）</option>';

    categories.forEach(category => {
        const option = document.createElement('option');
        option.value = String(category.id);
        option.textContent = category.name;
        categorySelect.appendChild(option);
    });

    categorySelect.disabled = categories.length === 0;

    if (previousValue && categories.some(category => String(category.id) === previousValue)) {
        categorySelect.value = previousValue;
    } else {
        categorySelect.value = '';
    }
}

async function handleSiteSelection(forceRefresh = false, { notify = false } = {}) {
    if (!siteSelect) {
        return;
    }

    const selectedId = siteSelect.value;
    refreshCategoriesButton.disabled = !selectedId;

    if (!selectedId) {
        populateCategorySelect([]);
        return;
    }

    const account = wpAccounts.find(item => item.id === selectedId);
    if (!account) {
        populateCategorySelect([]);
        return;
    }

    if (!forceRefresh && categoryCache.has(account.id)) {
        populateCategorySelect(categoryCache.get(account.id) || []);
        return;
    }

    categorySelect.disabled = true;
    categorySelect.innerHTML = '<option value="">正在加载分类…</option>';

    if (notify) {
        showStatus('正在获取分类列表…');
    }

    try {
        const categories = await fetchCategories(account);
        categoryCache.set(account.id, categories);
        populateCategorySelect(categories);
        if (notify) {
            if (categories.length > 0) {
                showStatus('分类列表已更新。', 'success');
            } else {
                showStatus('该站点暂无分类或当前账号无访问权限。', 'info');
            }
        }
    } catch (error) {
        populateCategorySelect([]);
        showStatus(`获取分类失败：${error.message}`, 'error');
    } finally {
        updatePublishControlsState();
    }
}

async function fetchCategories(account) {
    const response = await authenticatedFetch(account, '/wp/v2/categories?per_page=100');
    if (!response.ok) {
        throw new Error(await parseError(response));
    }

    const data = await response.json();
    return (Array.isArray(data) ? data : []).map(item => ({
        id: item.id,
        name: item.name
    }));
}

async function publishDraftToWordPress() {
    if (!publishButton || publishButton.disabled) {
        return;
    }

    const accountId = siteSelect?.value;
    if (!accountId) {
        showStatus('请选择要发布的站点。', 'error');
        return;
    }

    const account = wpAccounts.find(item => item.id === accountId);
    if (!account) {
        showStatus('未找到选定站点，请刷新后重试。', 'error');
        return;
    }

    const title = (postTitleInput?.value || '').trim();
    if (!title) {
        showStatus('请填写文章标题。', 'error');
        return;
    }

    const content = prettifyHtml(getCurrentHtml() || '');
    if (!content.trim()) {
        showStatus('内容为空，请先添加文章内容。', 'error');
        return;
    }

    const tags = parseTags(postTagsInput?.value || '');

    showStatus('正在发布到 WordPress 草稿箱，请稍候…');

    try {
        const tagIds = tags.length > 0 ? await ensureTags(account, tags) : [];
        const categoryId = categorySelect && categorySelect.value ? Number(categorySelect.value) : null;

        const payload = {
            title,
            content,
            status: 'draft'
        };

        if (categoryId) {
            payload.categories = [categoryId];
        }

        if (tagIds.length > 0) {
            payload.tags = tagIds;
        }

        const response = await authenticatedFetch(account, '/wp/v2/posts', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(await parseError(response));
        }

        const result = await response.json();
        const postId = result?.id ? `（ID: ${result.id}）` : '';
        showStatus(`已成功发布到草稿箱${postId}。`, 'success');
    } catch (error) {
        showStatus(`发布失败：${error.message}`, 'error');
    }
}

async function ensureTags(account, tagNames) {
    const uniqueNames = Array.from(new Set(tagNames.map(name => name.trim()).filter(Boolean)));
    const tagIds = [];

    for (const name of uniqueNames) {
        const existing = await searchTag(account, name);
        if (existing) {
            tagIds.push(existing.id);
            continue;
        }

        const created = await createTag(account, name);
        if (created?.id) {
            tagIds.push(created.id);
        }
    }

    return tagIds;
}

async function searchTag(account, name) {
    const response = await authenticatedFetch(
        account,
        `/wp/v2/tags?search=${encodeURIComponent(name)}&per_page=100`
    );

    if (!response.ok) {
        throw new Error(await parseError(response));
    }

    const data = await response.json();
    if (!Array.isArray(data)) {
        return null;
    }

    return data.find(tag => typeof tag.name === 'string' && tag.name.toLowerCase() === name.toLowerCase()) || null;
}

async function createTag(account, name) {
    const response = await authenticatedFetch(account, '/wp/v2/tags', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ name })
    });

    if (!response.ok) {
        throw new Error(await parseError(response));
    }

    return response.json();
}

function parseTags(value) {
    if (!value) {
        return [];
    }

    return value
        .split(',')
        .map(item => item.trim())
        .filter(item => item.length > 0);
}

function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = value;
    return div.innerHTML;
}

async function parseError(response) {
    let message = `HTTP ${response.status}`;

    try {
        const text = await response.text();
        if (!text) {
            return message;
        }

        try {
            const data = JSON.parse(text);
            if (data && data.message) {
                message = data.message;
            } else if (typeof data === 'string') {
                message = data;
            } else {
                message = text;
            }
        } catch (error) {
            message = text;
        }
    } catch (error) {
        // ignore parsing errors
    }

    return message;
}

function getApiUrl(account, endpoint) {
    const base = account.url.replace(/\/+$/, '');
    return `${base}/wp-json${endpoint}`;
}

function authenticatedFetch(account, endpoint, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Basic ${btoa(`${account.username}:${account.password}`)}`);

    return fetch(getApiUrl(account, endpoint), {
        ...options,
        headers
    });
}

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
