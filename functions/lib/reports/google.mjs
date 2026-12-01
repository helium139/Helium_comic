import {ReportError, fail} from "./accounting.mjs";
const DRIVE = "https://www.googleapis.com/drive/v3";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
export function workbookRows(report) {
  return {summary: [["Team", "Month", "Valid Views", "Percent of Site Views"],
    ...report.teams.map((team) => [team.teamName, report.month, team.validViews, report.totalValidViews ? team.validViews / report.totalValidViews : 0]),
    ["TOTAL", report.month, report.totalValidViews, report.totalValidViews ? 1 : 0]],
  mangas: [["Team", "Manga", "Valid Views"], ...report.mangas.map((row) => [row.teamName, row.mangaTitle, row.validViews]), ["TOTAL", "", report.totalValidViews]]};
}
const fileFields = "id,mimeType,parents,appProperties,trashed,ownedByMe,permissions(role,type),capabilities(canAddChildren)";
const safeId = (id) => {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(id)) fail("failed-precondition", "Invalid Google file configuration");
  return encodeURIComponent(id);
};
export function createGoogleExporter({clientId, clientSecret, refreshToken, fetchImpl = fetch, deadline = Date.now() + 480000, atomicSnapshot = false, stagingLabel = null}) {
  let token; let expires = 0; let checkedFolder;
  function requestSignal() {
    const remaining = deadline - Date.now();
    if (remaining <= 0) fail("deadline-exceeded", "Export time budget exhausted; retry the incomplete report");
    return AbortSignal.timeout(Math.min(20000, remaining));
  }
  async function accessToken() {
    if (token && expires > Date.now() + 60000) return token;
    const response = await fetchImpl("https://oauth2.googleapis.com/token", {method: "POST", redirect: "manual", signal: requestSignal(),
      body: new URLSearchParams({client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token"})});
    if (!response.ok) throw new ReportError("failed-precondition", "Google authorization needs owner attention");
    const result = await response.json();
    if (!result.access_token) throw new ReportError("failed-precondition", "Google authorization unavailable");
    token = result.access_token; expires = Date.now() + Number(result.expires_in || 3600) * 1000;
    return token;
  }
  async function request(method, url, body) {
    const authorization = await accessToken();
    const response = await fetchImpl(url, {method, redirect: "manual", signal: requestSignal(), headers: {"Authorization": `Bearer ${authorization}`, "Content-Type": "application/json"},
      ...(body === undefined ? {} : {body: JSON.stringify(body)})});
    if (!response.ok) {
      const error = new ReportError("unavailable", "Google report export failed; check owner access and API configuration");
      // HTTP rejections prove this create did not succeed; timeouts/5xx do not.
      error.definitiveRejection = [400, 401, 403, 404, 422, 429].includes(response.status);
      throw error;
    }
    return response.status === 204 ? {} : response.json();
  }
  async function folder(report, force = false) {
    if (!force && checkedFolder === report.driveFolderId) return;
    const row = await request("GET", `${DRIVE}/files/${safeId(report.driveFolderId)}?fields=${encodeURIComponent(fileFields)}`);
    if (row.mimeType !== "application/vnd.google-apps.folder" || row.trashed || !row.ownedByMe || (!Array.isArray(row.permissions) || row.permissions.some((permission) => permission.role !== "owner"))) fail("failed-precondition", "Report folder must be private and owned by the authorized owner");
    checkedFolder = report.driveFolderId;
    return row;
  }
  async function find(report) {
    await folder(report);
    const q = `trashed = false and appProperties has { key='heliumReportKey' and value='${report.exportKey}' }`;
    const query = new URLSearchParams({q, spaces: "drive", pageSize: "100", fields: "files(id),nextPageToken"});
    const result = await request("GET", `${DRIVE}/files?${query}`);
    if (result.nextPageToken) fail("failed-precondition", "Export files require owner reconciliation");
    return result.files || [];
  }
  async function verify(id, report) {
    await folder(report);
    const row = await request("GET", `${DRIVE}/files/${safeId(id)}?fields=${encodeURIComponent(fileFields)}`);
    if (row.mimeType !== "application/vnd.google-apps.spreadsheet" || row.trashed || !row.ownedByMe || !row.parents?.includes(report.driveFolderId) ||
      row.appProperties?.heliumReportKey !== report.exportKey || row.appProperties?.snapshotHash !== report.snapshotHash || (!Array.isArray(row.permissions) || row.permissions.some((permission) => permission.role !== "owner"))) fail("failed-precondition", "Export file requires owner reconciliation");
    return row;
  }
  async function create(report) {
    return request("POST", `${DRIVE}/files?fields=id`, {name: stagingLabel ? `${stagingLabel} — ${report.month}` : `HeliumTG Monthly Views - ${report.month}`, mimeType: "application/vnd.google-apps.spreadsheet",
      parents: [report.driveFolderId], appProperties: {heliumReportKey: report.exportKey, snapshotHash: report.snapshotHash}});
  }
  const titles = ["Team Summary", "Manga Breakdown"];
  function datasetsFor(report) {
    const rows = workbookRows(report);
    return [rows.summary, rows.mangas].map(data => stagingLabel && atomicSnapshot ? [[stagingLabel], ...data] : data);
  }
  async function inspectPopulation(id, report) {
    if (!atomicSnapshot) fail("failed-precondition", "Atomic export required for reconciliation");
    await verify(id, report);
    const url = `${SHEETS}/${safeId(id)}`;
    const sheet = await request("GET", `${url}?fields=sheets.properties,developerMetadata`);
    const snapshots = (sheet.developerMetadata || []).filter(item => item.metadataKey.startsWith("helium_view_snapshot_"));
    if (snapshots.length && (snapshots.length !== 1 || snapshots[0].metadataKey !== "helium_view_snapshot_" + report.month ||
        snapshots[0].metadataValue !== report.snapshotHash)) fail("failed-precondition", "Export snapshot marker differs");
    const expected = datasetsFor(report);
    for (const [index, title] of titles.entries()) {
      if (!sheet.sheets.some(item => item.properties.title === title)) {
        if (snapshots.length) fail("failed-precondition", "Export report tab is missing");
        continue;
      }
      const query = new URLSearchParams({ranges: "'" + title + "'", fields: "sheets(data(rowData(values(userEnteredValue)))" + ")"});
      const grid = await request("GET", `${url}?${query}`);
      const actual = (grid.sheets?.[0]?.data?.[0]?.rowData || []).map(row => {
        const cells = (row.values || []).map(cell => {
          const value = cell.userEnteredValue;
          if (!value) return null;
          if ("stringValue" in value) return value.stringValue;
          if ("numberValue" in value) return value.numberValue;
          fail("failed-precondition", "Export contains an unexpected cell type");
        });
        while (cells.at(-1) === null) cells.pop();
        return cells;
      });
      while (actual.at(-1)?.length === 0) actual.pop();
      // Sheets omits userEnteredValue for an explicitly written empty string.
      // Keep exact row shape and typed values for every nonempty cell.
      const same = actual.length === expected[index].length && actual.every((row, r) => {
        const wanted = expected[index][r];
        return row.length <= wanted.length && wanted.every((value, c) =>
          row[c] === value || (value === "" && (row[c] === null || row[c] === undefined)));
      });
      if (snapshots.length ? !same : actual.length > 0) {
        fail("failed-precondition", "Export tab content differs from the sealed snapshot");
      }
    }
    return snapshots.length ? "complete" : "empty";
  }
  async function populate(id, report) {
    const url = `${SHEETS}/${safeId(id)}`;
    const existing = await request("GET", `${url}?fields=sheets.properties${atomicSnapshot ? ",developerMetadata" : ""}`);
    const snapshotKey = "helium_view_snapshot_" + report.month;
    if (atomicSnapshot) {
      const snapshots = (existing.developerMetadata || []).filter(item => item.metadataKey.startsWith("helium_view_snapshot_"));
      if (snapshots.length) {
        if (snapshots.length !== 1 || snapshots[0].metadataKey !== snapshotKey ||
            snapshots[0].metadataValue !== report.snapshotHash) fail("failed-precondition", "Export snapshot differs; owner reconciliation required");
        return;
      }
    }
    const requests = []; const ids = [];
    let nextId = Math.max(0, ...existing.sheets.map((sheet) => sheet.properties.sheetId)) + 1;
    for (const title of titles) {
      const sheet = existing.sheets.find((item) => item.properties.title === title);
      const sheetId = sheet?.properties.sheetId ?? nextId++;
      ids.push(sheetId);
      if (!sheet) requests.push({addSheet: {properties: {sheetId, title}}});
    }
    const rows = workbookRows(report);
    const datasets = datasetsFor(report);
    for (let index = 0; index < ids.length; index++) {
      requests.push({updateSheetProperties: {properties: {sheetId: ids[index], gridProperties: {frozenRowCount: stagingLabel && atomicSnapshot ? 2 : 1, rowCount: Math.max(100, datasets[index].length), columnCount: 4}}, fields: "gridProperties"}});
    }
    if (atomicSnapshot) {
      if (!/^[a-f0-9]{64}$/.test(report.snapshotHash ?? "") || new TextEncoder().encode(JSON.stringify(datasets)).length > 131072) {
        fail("failed-precondition", "Snapshot exceeds atomic export envelope");
      }
      for (const [index, data] of datasets.entries()) {
        requests.push({updateCells: {
          start: {sheetId: ids[index], rowIndex: 0, columnIndex: 0},
          rows: data.map(row => ({values: row.map(value => ({
            userEnteredValue: typeof value === "number" ? {numberValue: value} : {stringValue: value},
          }))})),
          fields: "userEnteredValue",
        }});
      }
      requests.push({repeatCell: {
        range: {sheetId: ids[0], startRowIndex: stagingLabel ? 2 : 1, endRowIndex: datasets[0].length, startColumnIndex: 3, endColumnIndex: 4},
        cell: {userEnteredFormat: {numberFormat: {type: "PERCENT", pattern: "0.00%"}}}, fields: "userEnteredFormat.numberFormat",
      }}, {createDeveloperMetadata: {developerMetadata: {
        metadataKey: snapshotKey, metadataValue: report.snapshotHash, visibility: "DOCUMENT", location: {spreadsheet: true},
      }}});
      await request("POST", `${url}:batchUpdate`, {requests});
      return;
    }
    await request("POST", `${url}:batchUpdate`, {requests});
    // RAW values prevent team/manga names beginning '=' becoming spreadsheet formulas.
    for (const [index, data] of datasets.entries()) {
      for (let offset = 0; offset < data.length; offset += 200) {
        await request("POST", `${url}/values:batchUpdate`, {valueInputOption: "RAW", data: [{range: `'${titles[index]}'!A${offset + 1}`, values: data.slice(offset, offset + 200)}]});
      }
    }
    const formatting = [];
    for (const [index, sheetId] of ids.entries()) {
      const columns = index === 0 ? 4 : 3;
      for (const [startRowIndex, endRowIndex] of [[0, 1], [datasets[index].length - 1, datasets[index].length]]) {
        formatting.push({repeatCell: {range: {sheetId, startRowIndex, endRowIndex, startColumnIndex: 0, endColumnIndex: columns},
          cell: {userEnteredFormat: {textFormat: {bold: true}, backgroundColor: {red: 0.85, green: 0.9, blue: 0.98}}}, fields: "userEnteredFormat"}});
      }
      formatting.push({repeatCell: {range: {sheetId, startRowIndex: 1, endRowIndex: datasets[index].length, startColumnIndex: 2, endColumnIndex: 3},
        cell: {userEnteredFormat: {numberFormat: {type: "NUMBER", pattern: "#,##0"}}}, fields: "userEnteredFormat.numberFormat"}});
      formatting.push({autoResizeDimensions: {dimensions: {sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: columns}}});
      formatting.push({updateDimensionProperties: {range: {sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: index === 0 ? 1 : 2}, properties: {pixelSize: 260}, fields: "pixelSize"}});
    }
    formatting.push({repeatCell: {range: {sheetId: ids[0], startRowIndex: 1, endRowIndex: rows.summary.length, startColumnIndex: 3, endColumnIndex: 4},
      cell: {userEnteredFormat: {numberFormat: {type: "PERCENT", pattern: "0.00%"}}}, fields: "userEnteredFormat.numberFormat"}});
    await request("POST", `${url}:batchUpdate`, {requests: formatting});
  }
  async function checkFolder(report) {
    const row = await folder(report, true);
    if (row?.capabilities?.canAddChildren !== true) fail("failed-precondition", "Report folder cannot accept new files");
  }
  return {find, verify, create, populate, inspectPopulation, checkFolder};
}
