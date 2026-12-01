// This asset is configured separately for each deployment target.
export const MIGRATION_ROUTING = Object.freeze({
    views: 'cloudflare',
    reports: 'cloudflare',
    authority: 'cloudflare',
    workerURL: 'https://helium-view-ledger-prod.mylengoctra06.workers.dev',
});

export function appDataOrigin(page, override) {
    if (override) return override;
    return ['heliumtg.com', 'www.heliumtg.com'].includes(page.hostname)
        ? MIGRATION_ROUTING.workerURL
        : page.origin;
}
