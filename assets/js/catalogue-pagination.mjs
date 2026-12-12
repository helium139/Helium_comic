export const CATALOGUE_PAGE_SIZE = 24;

export function cataloguePage(entries, value, size = CATALOGUE_PAGE_SIZE) {
    const total = Math.max(1, Math.ceil(entries.length / size));
    const requested = /^\d+$/.test(value ?? '') ? Number(value) : 1;
    const page = Math.min(total, Math.max(1, requested));
    return { page, total, items: entries.slice((page - 1) * size, page * size) };
}

export function pageURL(url, page) {
    const next = new URL(url);
    if (page === 1) next.searchParams.delete('page');
    else next.searchParams.set('page', String(page));
    return next;
}

export function pageNumbers(page, total) {
    return [...new Set([1, page - 1, page, page + 1, total])]
        .filter(number => number >= 1 && number <= total).sort((a, b) => a - b);
}

export function mountCataloguePagination({ nav, getEntries, render, controls = {} }) {
    function restore() {
        const url = new URL(location.href);
        for (const [key, { input, fallback }] of Object.entries(controls)) {
            const value = url.searchParams.get(key) ?? fallback;
            input.value = value;
            if (input.tagName === 'SELECT' && input.value !== value) input.value = fallback;
        }
        const entries = getEntries();
        const result = cataloguePage(entries, url.searchParams.get('page'));
        const canonical = pageURL(url, result.page);
        if (canonical.href !== url.href) history.replaceState(history.state, '', canonical);
        render(result.items, entries.length);
        const hadFocus = nav.contains(document.activeElement);
        nav.replaceChildren();
        nav.hidden = result.total <= 1;
        if (nav.hidden) return;
        function link(label, page, current = false, disabled = false) {
            const item = document.createElement(current || disabled ? 'span' : 'a');
            item.textContent = label;
            if (current) {
                item.setAttribute('aria-current', 'page');
                item.tabIndex = -1;
            }
            if (disabled) item.setAttribute('aria-disabled', 'true');
            if (item.tagName === 'A') {
                item.href = pageURL(location.href, page);
                item.addEventListener('click', event => {
                    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
                        event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    history.pushState(history.state, '', item.href);
                    restore();
                    document.getElementById(nav.dataset.list)?.scrollIntoView({ block: 'start' });
                });
            }
            nav.append(item);
        }
        link('Trước', result.page - 1, false, result.page === 1);
        let previous = 0;
        for (const number of pageNumbers(result.page, result.total)) {
            if (number - previous > 1) nav.append(document.createTextNode('…'));
            link(String(number), number, number === result.page);
            previous = number;
        }
        link('Sau', result.page + 1, false, result.page === result.total);
        if (hadFocus) nav.querySelector('[aria-current]').focus({ preventScroll: true });
    }

    for (const [key, { input, fallback }] of Object.entries(controls)) {
        input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', () => {
            const current = new URL(location.href);
            const next = pageURL(current, 1);
            if (input.value === fallback) next.searchParams.delete(key);
            else next.searchParams.set(key, input.value);
            if (next.href !== current.href) {
                const method = input.tagName === 'SELECT' || current.searchParams.has('page')
                    ? 'pushState' : 'replaceState';
                history[method](history.state, '', next);
            }
            restore();
        });
    }
    addEventListener('popstate', restore);
    restore();
}
