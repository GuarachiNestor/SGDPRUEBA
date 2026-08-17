// ============================================================
// ESTADO GLOBAL
// ============================================================
let accessToken = null;
let tokenExpiry = 0;
let userInfo = null;      // { name, email }
let driveFolderId = null; // carpeta "BoletasApp" en el Drive del vendedor
let driveFileId = null;   // archivo boletas.json dentro de esa carpeta
let boletas = [];         // [{id, cliente, numero, monto, fecha, nota, rendida, fechaRendicion}]
let activeTab = "pendientes";
let tokenClient = null;

const DRIVE_FOLDER_NAME = "BoletasApp";
const DRIVE_FILE_NAME = "boletas.json";

// ============================================================
// ARRANQUE
// ============================================================
window.addEventListener("load", () => {
  emailjs.init({ publicKey: CONFIG.EMAILJS_PUBLIC_KEY });
  setupGoogleLogin();
  setupFormHandlers();
  tryRestoreSession();
});

function setupGoogleLogin() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    scope: "openid email profile https://www.googleapis.com/auth/drive.file",
    callback: onTokenResponse,
  });

  const btn = document.createElement("button");
  btn.className = "btn-primary";
  btn.textContent = "Ingresar con Google";
  btn.onclick = () => tokenClient.requestAccessToken({ prompt: "consent" });
  document.getElementById("google-btn").appendChild(btn);
}

function tryRestoreSession() {
  const saved = localStorage.getItem("boletas_session");
  if (!saved) return;
  try {
    const s = JSON.parse(saved);
    if (s.tokenExpiry > Date.now()) {
      accessToken = s.accessToken;
      tokenExpiry = s.tokenExpiry;
      userInfo = s.userInfo;
      driveFolderId = s.driveFolderId;
      driveFileId = s.driveFileId;
      loadLocalBoletas();
      showApp();
    }
  } catch (e) { /* sesión corrupta, se ignora */ }
}

async function onTokenResponse(resp) {
  if (resp.error) {
    showToast("No se pudo iniciar sesión. Probá de nuevo.");
    return;
  }
  accessToken = resp.access_token;
  tokenExpiry = Date.now() + (resp.expires_in - 60) * 1000;

  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: "Bearer " + accessToken },
  });
  userInfo = await res.json();

  await ensureDriveFolder();
  await ensureDriveFile();
  await loadBoletasFromDrive();

  saveSession();
  showApp();
}

function saveSession() {
  localStorage.setItem("boletas_session", JSON.stringify({
    accessToken, tokenExpiry, userInfo, driveFolderId, driveFileId,
  }));
}

document.getElementById("logout-btn").addEventListener("click", () => {
  localStorage.removeItem("boletas_session");
  google.accounts.oauth2.revoke(accessToken, () => {});
  location.reload();
});

// ============================================================
// GOOGLE DRIVE
// ============================================================
async function driveFetch(url, options = {}) {
  options.headers = { ...(options.headers || {}), Authorization: "Bearer " + accessToken };
  const res = await fetch(url, options);
  if (!res.ok) throw new Error("Error de Drive: " + res.status);
  return res;
}

async function ensureDriveFolder() {
  const q = encodeURIComponent(
    `name='${DRIVE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
  const data = await res.json();

  if (data.files && data.files.length > 0) {
    driveFolderId = data.files[0].id;
    return;
  }

  const createRes = await driveFetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
  });
  const created = await createRes.json();
  driveFolderId = created.id;
}

async function ensureDriveFile() {
  const q = encodeURIComponent(
    `name='${DRIVE_FILE_NAME}' and '${driveFolderId}' in parents and trashed=false`
  );
  const res = await driveFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
  const data = await res.json();

  if (data.files && data.files.length > 0) {
    driveFileId = data.files[0].id;
    return;
  }

  // crear archivo vacío
  const metadata = { name: DRIVE_FILE_NAME, parents: [driveFolderId] };
  const boundary = "boletasapp";
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n[]\r\n--${boundary}--`;

  const createRes = await driveFetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id",
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    }
  );
  const created = await createRes.json();
  driveFileId = created.id;
}

async function loadBoletasFromDrive() {
  try {
    const res = await driveFetch(`https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`);
    const remote = await res.json();
    // el archivo de Drive es la fuente de verdad al iniciar sesión
    boletas = Array.isArray(remote) ? remote : [];
    saveLocalBoletas();
  } catch (e) {
    // si falla, seguimos con lo que haya en el navegador
    loadLocalBoletas();
  }
}

async function saveBoletasToDrive() {
  try {
    await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${driveFileId}?uploadType=media`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(boletas),
      }
    );
  } catch (e) {
    showToast("Se guardó en el equipo, pero falló el respaldo en Drive.");
  }
}

// ============================================================
// ALMACENAMIENTO LOCAL (respaldo rápido / offline)
// ============================================================
function localKey() {
  return "boletas_data_" + (userInfo ? userInfo.email : "anon");
}
function saveLocalBoletas() {
  localStorage.setItem(localKey(), JSON.stringify(boletas));
}
function loadLocalBoletas() {
  const raw = localStorage.getItem(localKey());
  boletas = raw ? JSON.parse(raw) : [];
}

async function persistBoletas() {
  saveLocalBoletas();
  await saveBoletasToDrive();
  renderAll();
}

// ============================================================
// UI: PANTALLAS
// ============================================================
function showApp() {
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-screen").classList.remove("hidden");
  document.getElementById("user-name").textContent = userInfo.name || "Vendedor";
  document.getElementById("user-email").textContent = userInfo.email || "";
  document.getElementById("f-fecha").valueAsDate = new Date();
  renderAll();
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.add("hidden"), 3500);
}

// ============================================================
// FORMULARIO
// ============================================================
function setupFormHandlers() {
  document.getElementById("boleta-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const boleta = {
      id: crypto.randomUUID(),
      cliente: document.getElementById("f-cliente").value.trim(),
      numero: document.getElementById("f-numero").value.trim(),
      monto: parseFloat(document.getElementById("f-monto").value),
      fecha: document.getElementById("f-fecha").value,
      nota: document.getElementById("f-nota").value.trim(),
      rendida: false,
      fechaRendicion: null,
    };
    boletas.unshift(boleta);
    await persistBoletas();
    e.target.reset();
    document.getElementById("f-fecha").valueAsDate = new Date();
    showToast("Boleta guardada.");
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeTab = btn.dataset.tab;
      renderList();
    });
  });

  document.getElementById("rendir-btn").addEventListener("click", openRendirModal);
  document.getElementById("rendir-cancel").addEventListener("click", closeRendirModal);
  document.getElementById("rendir-confirm").addEventListener("click", confirmRendicion);
}

// ============================================================
// RENDER
// ============================================================
function renderAll() {
  renderSummary();
  renderList();
}

function fmtMoney(n) {
  return "$" + Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function renderSummary() {
  const pendientes = boletas.filter((b) => !b.rendida);
  const rendidas = boletas.filter((b) => b.rendida);
  document.getElementById("summary-pending-count").textContent = pendientes.length;
  document.getElementById("summary-pending-amount").textContent = fmtMoney(pendientes.reduce((s, b) => s + b.monto, 0));
  document.getElementById("summary-rendered-count").textContent = rendidas.length;
  document.getElementById("summary-rendered-amount").textContent = fmtMoney(rendidas.reduce((s, b) => s + b.monto, 0));
}

function renderList() {
  const list = document.getElementById("boletas-list");
  const empty = document.getElementById("empty-state");
  list.innerHTML = "";

  const items = boletas.filter((b) => (activeTab === "pendientes" ? !b.rendida : b.rendida));

  if (items.length === 0) {
    empty.classList.remove("hidden");
  } else {
    empty.classList.add("hidden");
  }

  items.forEach((b) => {
    const row = document.createElement("div");
    row.className = "boleta-ticket";

    let checkboxHtml = "";
    if (activeTab === "pendientes") {
      checkboxHtml = `<input type="checkbox" class="boleta-check" data-id="${b.id}" />`;
    }

    row.innerHTML = `
      ${checkboxHtml}
      <div class="boleta-main">
        <div class="boleta-cliente">${escapeHtml(b.cliente)}</div>
        <div class="boleta-meta">N° ${escapeHtml(b.numero)} · ${b.fecha}${b.nota ? " · " + escapeHtml(b.nota) : ""}</div>
      </div>
      <div class="boleta-monto">${fmtMoney(b.monto)}</div>
      ${b.rendida ? '<span class="boleta-stamp">Rendida</span>' : ""}
    `;
    list.appendChild(row);
  });

  document.querySelectorAll(".boleta-check").forEach((cb) => {
    cb.addEventListener("change", updateRendirButton);
  });
  updateRendirButton();
}

function escapeHtml(s) {
  return (s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function updateRendirButton() {
  const selected = document.querySelectorAll(".boleta-check:checked").length;
  document.getElementById("rendir-btn").disabled = selected === 0;
}

// ============================================================
// RENDICIÓN
// ============================================================
function getSelectedIds() {
  return Array.from(document.querySelectorAll(".boleta-check:checked")).map((cb) => cb.dataset.id);
}

function openRendirModal() {
  const ids = getSelectedIds();
  const selected = boletas.filter((b) => ids.includes(b.id));
  const total = selected.reduce((s, b) => s + b.monto, 0);
  const detalle = selected.map((b) => `• ${b.cliente} — N° ${b.numero} — ${fmtMoney(b.monto)}`).join("\n");
  document.getElementById("rendir-modal-summary").textContent =
    `${selected.length} boleta(s) por un total de ${fmtMoney(total)}.\n\n${detalle}\n\nSe va a enviar un mail a ${CONFIG.ADMIN_EMAIL}.`;
  document.getElementById("rendir-modal").dataset.ids = JSON.stringify(ids);
  document.getElementById("rendir-modal").classList.remove("hidden");
}

function closeRendirModal() {
  document.getElementById("rendir-modal").classList.add("hidden");
}

async function confirmRendicion() {
  const ids = JSON.parse(document.getElementById("rendir-modal").dataset.ids || "[]");
  const selected = boletas.filter((b) => ids.includes(b.id));
  if (selected.length === 0) return;

  const total = selected.reduce((s, b) => s + b.monto, 0);
  const detalle = selected.map((b) => `${b.fecha} | ${b.cliente} | N° ${b.numero} | ${fmtMoney(b.monto)}${b.nota ? " | " + b.nota : ""}`).join("\n");
  const fecha = new Date().toLocaleString("es-AR");

  const confirmBtn = document.getElementById("rendir-confirm");
  confirmBtn.disabled = true;
  confirmBtn.textContent = "Enviando...";

  try {
    await emailjs.send(CONFIG.EMAILJS_SERVICE_ID, CONFIG.EMAILJS_TEMPLATE_ID, {
      to_email: CONFIG.ADMIN_EMAIL,
      from_name: userInfo.name,
      from_email: userInfo.email,
      cantidad: selected.length,
      total: fmtMoney(total),
      fecha_rendicion: fecha,
      detalle: detalle,
    });

    selected.forEach((b) => {
      b.rendida = true;
      b.fechaRendicion = fecha;
    });
    await persistBoletas();
    closeRendirModal();
    showToast("Rendición enviada a administración.");
  } catch (e) {
    showToast("No se pudo enviar el mail. Revisá tu conexión e intentá de nuevo.");
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Enviar a administración";
  }
}
