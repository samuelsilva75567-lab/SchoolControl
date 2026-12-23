// ==========================================
// SCHOOLCONTROL - PAINEL ADMINISTRATIVO (FIREBASE AUTH + FIRESTORE)
// ==========================================

const CHAVE_QR_PADRAO = "SCHOOLCONTROL-A30DC0FB-F9E9-467A-886D-542D9B820F67";
const CHAVE_ALUNO_SALVO_QR = "schoolcontrol_aluno_salvo";

const COL_ALUNOS = "sc_alunos";
const COL_BLOQUEADOS_QR = "sc_alunos_bloqueados";
const COL_MOVIMENTACOES = "sc_movimentacoes";
const COL_CONFIG = "sc_config";
const COL_ADMINS = "admins";

let telaAtualAdmin = "inicio";
let dashboardOverlayAberto = false;
let subModalDashboardAberto = false;

let alunos = [];
let alunosBloqueados = [];
let movimentacoes = [];
let unsubAlunos = null;
let unsubBloqueados = null;
let unsubMovimentacoes = null;
let firestoreConectado = false;

// Estado dos filtros do Dashboard
let filtroDashboardBusca = "";
let filtroDashboardTipo = "todos";
let filtroDashboardTurma = "todas";
let limiteFeedDashboard = 5;

try {
  alunos = JSON.parse(localStorage.getItem("schoolcontrol_alunos")) || [];
  movimentacoes = JSON.parse(localStorage.getItem("schoolcontrol_movimentacoes")) || [];
} catch {
  alunos = [];
  movimentacoes = [];
}

function temFirestore() {
  return Boolean(window.firebaseAtivo && window.firebaseDB && window.firebaseFirestore);
}

function temAuth() {
  return Boolean(window.firebaseAuth && window.firebaseAuthSDK);
}

function obterBaseUrlPainel() {
  return window.location.href
    .replace(/index\.html.*$/, "")
    .replace(/[?#].*$/, "")
    .replace(/\/$/, "");
}

function escaparHTML(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, letra => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[letra]);
}

function limparCPF(valor) {
  return String(valor ?? "").replace(/\D/g, "").slice(0, 11);
}

function formatarCPF(valor) {
  const digitos = limparCPF(valor);
  return digitos
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

function validarCPF(cpf) {
  const limpo = limparCPF(cpf);
  if (limpo.length !== 11 || /^(\d)\1{10}$/.test(limpo)) {
    return false;
  }

  let soma = 0;
  for (let i = 0; i < 9; i++) {
    soma += parseInt(limpo.charAt(i), 10) * (10 - i);
  }
  let resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  if (resto !== parseInt(limpo.charAt(9), 10)) {
    return false;
  }

  soma = 0;
  for (let i = 0; i < 10; i++) {
    soma += parseInt(limpo.charAt(i), 10) * (11 - i);
  }
  resto = (soma * 10) % 11;
  if (resto === 10 || resto === 11) resto = 0;
  return resto === parseInt(limpo.charAt(10), 10);
}

function dataDeHoje() {
  const agora = new Date();
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function salvarAlunosLocal() {
  localStorage.setItem("schoolcontrol_alunos", JSON.stringify(alunos));
}

function salvarMovimentacoesLocal() {
  localStorage.setItem("schoolcontrol_movimentacoes", JSON.stringify(movimentacoes));
}

function normalizarAlunoDoc(raw, docId = "") {
  const cpfLimpo = limparCPF(raw.cpf_limpo || raw.cpfLimpo || raw.cpf || docId);
  return {
    id: raw.id || docId || cpfLimpo,
    nome: raw.nome || "",
    turma: raw.turma || "",
    cpf: formatarCPF(raw.cpf || cpfLimpo),
    cpfLimpo
  };
}

function normalizarBloqueadoDoc(raw, docId = "") {
  const cpfLimpo = limparCPF(raw.cpf_limpo || raw.cpfLimpo || raw.cpf || docId);
  return {
    cpfLimpo,
    cpf: formatarCPF(raw.cpf || cpfLimpo),
    nome: raw.nome || "Aluno sem nome",
    turma: raw.turma || "Sem turma",
    bloqueadoEm: raw.bloqueado_em || raw.bloqueadoEm || ""
  };
}

function normalizarMovDoc(raw, docId = "") {
  const dataHora = raw.dataHora || raw.data_hora || new Date().toISOString();
  const cpfLimpo = limparCPF(raw.cpfLimpo || raw.cpf_limpo || raw.cpf);
  const dia = raw.dia || dataDeHoje();
  return {
    id: docId || raw.id || "",
    alunoId: raw.alunoId || raw.aluno_id || "",
    cpf: formatarCPF(raw.cpf || cpfLimpo),
    cpfLimpo,
    nome: raw.nome || "",
    turma: raw.turma || "",
    tipo: raw.tipo || "Entrada",
    dataHora,
    dia
  };
}

// ==========================================
// SINCRONIZAÇÃO COM FIRESTORE
// ==========================================

async function usuarioEhAdmin(user) {
  if (!user || !temFirestore()) return false;
  const { doc, getDoc } = window.firebaseFirestore;
  try {
    const snap = await getDoc(doc(window.firebaseDB, COL_ADMINS, user.uid));
    return snap.exists() && snap.data()?.ativo !== false;
  } catch {
    return false;
  }
}

function pararEscutaFirestore() {
  if (unsubAlunos) {
    unsubAlunos();
    unsubAlunos = null;
  }
  if (unsubBloqueados) {
    unsubBloqueados();
    unsubBloqueados = null;
  }
  if (unsubMovimentacoes) {
    unsubMovimentacoes();
    unsubMovimentacoes = null;
  }
  firestoreConectado = false;
}

function atualizarTelaAtiva() {
  atualizarTopbarInfo();
  if (dashboardOverlayAberto) {
    mostrarTelaDashboard();
  }
  if (telaAtualAdmin === "inicio") mostrarTelaInicio();
  else if (telaAtualAdmin === "alunos") atualizarListaAlunos();
  else if (telaAtualAdmin === "excluidos") mostrarTelaExcluidos();
  else if (telaAtualAdmin === "entrada") mostrarTelaMovimentacao();
  else if (telaAtualAdmin === "historico") mostrarHistorico();
}

function iniciarEscutaFirestore() {
  if (!temFirestore()) {
    firestoreConectado = false;
    atualizarIndicadorNuvem();
    return;
  }

  const db = window.firebaseDB;
  const { collection, onSnapshot, query, getDocs } = window.firebaseFirestore;

  pararEscutaFirestore();

  unsubAlunos = onSnapshot(
    query(collection(db, COL_ALUNOS)),
    snap => {
      firestoreConectado = true;
      atualizarIndicadorNuvem();

      const listaNuvem = [];
      snap.forEach(d => {
        listaNuvem.push(normalizarAlunoDoc(d.data(), d.id));
      });

      alunos = listaNuvem;
      salvarAlunosLocal();
      atualizarResumo();
      atualizarTelaAtiva();
    },
    erro => {
      console.warn("Erro no listener de alunos do Firestore:", erro);
      firestoreConectado = false;
      atualizarIndicadorNuvem();
    }
  );

  unsubBloqueados = onSnapshot(
    query(collection(db, COL_BLOQUEADOS_QR)),
    snap => {
      const listaBloqueados = [];
      snap.forEach(d => {
        listaBloqueados.push(normalizarBloqueadoDoc(d.data(), d.id));
      });
      alunosBloqueados = listaBloqueados;
      if (telaAtualAdmin === "excluidos") {
        mostrarTelaExcluidos();
      }
    },
    erro => {
      console.warn("Erro no listener de alunos bloqueados do Firestore:", erro);
    }
  );

  unsubMovimentacoes = onSnapshot(
    query(collection(db, COL_MOVIMENTACOES)),
    snap => {
      firestoreConectado = true;
      atualizarIndicadorNuvem();

      const movsNuvem = [];
      snap.forEach(d => {
        movsNuvem.push(normalizarMovDoc(d.data(), d.id));
      });

      movsNuvem.sort((a, b) => new Date(b.dataHora) - new Date(a.dataHora));

      movimentacoes = movsNuvem;
      salvarMovimentacoesLocal();
      atualizarResumo();
      atualizarTelaAtiva();
    },
    erro => {
      console.warn("Erro no listener de movimentações do Firestore:", erro);
      firestoreConectado = false;
      atualizarIndicadorNuvem();
    }
  );

  getDocs(collection(db, COL_ALUNOS)).then(() => {
    firestoreConectado = true;
    atualizarIndicadorNuvem();
  }).catch(() => {
    atualizarIndicadorNuvem();
  });
}

// ==========================================
// OVERLAY EXCLUSIVO DO DASHBOARD + SUB-OVERLAY
// ==========================================

function garantirOverlayDashboard() {
  if (document.getElementById("dashboardOverlay")) return;

  const overlay = document.createElement("div");
  overlay.id = "dashboardOverlay";
  overlay.className = "dashboard-overlay";
  overlay.onclick = event => {
    if (event.target === overlay && !subModalDashboardAberto) {
      fecharOverlayDashboard();
    }
  };
  overlay.innerHTML = `
    <div class="dashboard-modal-card">
      <div class="dashboard-modal-topo">
        <h2>SchoolControl • Dashboard Operacional</h2>
        <button type="button" class="dashboard-modal-fechar" onclick="fecharOverlayDashboard()">✕ Fechar</button>
      </div>
      <div id="conteudoOverlayDashboard"></div>
    </div>
  `;
  document.body.appendChild(overlay);
}

function fecharOverlayDashboard() {
  const overlay = document.getElementById("dashboardOverlay");
  if (overlay) overlay.style.display = "none";
  dashboardOverlayAberto = false;
  if (telaAtualAdmin === "dashboard") {
    telaAtualAdmin = "inicio";
    atualizarBotoesAtivos("inicio");
  }
}

function garantirSubModalDashboard() {
  if (document.getElementById("modalAcaoDashboardOverlay")) return;

  const subOverlay = document.createElement("div");
  subOverlay.id = "modalAcaoDashboardOverlay";
  subOverlay.className = "modal-senha-overlay";
  subOverlay.style.zIndex = "9750";
  subOverlay.onclick = event => {
    if (event.target === subOverlay) fecharSubModalDashboard();
  };
  subOverlay.innerHTML = `
    <div class="modal-senha-card" style="max-width: 680px;">
      <div class="modal-senha-topo">
        <h3 id="tituloSubModalDashboard">SchoolControl • Ação</h3>
        <button type="button" onclick="fecharSubModalDashboard()">✕</button>
      </div>
      <div id="conteudoSubModalDashboard" style="margin-top: 12px;"></div>
    </div>
  `;
  document.body.appendChild(subOverlay);
}

function fecharSubModalDashboard() {
  const modal = document.getElementById("modalAcaoDashboardOverlay");
  if (modal) modal.style.display = "none";
  subModalDashboardAberto = false;
  if (dashboardOverlayAberto) {
    mostrarTelaDashboard();
  }
}

// ==========================================
// COMPONENTES VISUAIS PERSONALIZADOS
// ==========================================

function confirmarAcaoSchoolControl({
  titulo = "Confirmar exclusão",
  mensagem = "Tem certeza que deseja continuar?",
  textoConfirmar = "Excluir",
  textoCancelar = "Cancelar"
}) {
  return new Promise(resolve => {
    const anterior = document.getElementById("scToastConfirmacao");
    if (anterior) anterior.remove();

    const container = document.createElement("div");
    container.id = "scToastConfirmacao";
    container.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      width: 390px;
      max-width: calc(100vw - 32px);
      background: linear-gradient(145deg, #0b1324, #080d18);
      border: 1px solid #1e3a5f;
      border-left: 4px solid #ef4444;
      border-radius: 14px;
      padding: 20px 22px;
      box-shadow: 0 20px 45px rgba(0, 0, 0, 0.65);
      color: #f8fafc;
      font-family: inherit;
      z-index: 99999;
      opacity: 0;
      transform: translateY(14px);
      transition: opacity 0.22s ease, transform 0.22s ease;
    `;

    container.innerHTML = `
      <div style="display: flex; align-items: flex-start; gap: 12px; margin-bottom: 14px;">
        <div style="
          width: 36px; height: 36px; min-width: 36px; border-radius: 10px;
          background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.45);
          color: #fca5a5; display: flex; align-items: center; justify-content: center;
          font-size: 16px; font-weight: bold;
        ">!</div>
        <div style="flex: 1;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.7px; color: #60a5fa; font-weight: 700; margin-bottom: 3px;">
            SchoolControl • Confirmação
          </div>
          <h4 style="margin: 0 0 6px 0; font-size: 16px; color: #f8fafc; font-weight: 700;">
            ${escaparHTML(titulo)}
          </h4>
          <p style="margin: 0; font-size: 13.5px; line-height: 1.5; color: #cbd5e1;">
            ${escaparHTML(mensagem)}
          </p>
        </div>
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px;">
        <button type="button" id="scBtnCancelarConfirmacao" class="btn-sec">${escaparHTML(textoCancelar)}</button>
        <button type="button" id="scBtnAceitarConfirmacao" style="background: #dc2626; border: 1px solid #ef4444; color: #ffffff; padding: 9px 18px; border-radius: 8px; font-size: 13px; font-weight: 700; cursor: pointer;">
          ${escaparHTML(textoConfirmar)}
        </button>
      </div>
    `;

    document.body.appendChild(container);
    requestAnimationFrame(() => {
      container.style.opacity = "1";
      container.style.transform = "translateY(0)";
    });

    const fechar = resposta => {
      container.style.opacity = "0";
      container.style.transform = "translateY(14px)";
      setTimeout(() => container.remove(), 200);
      resolve(resposta);
    };

    document.getElementById("scBtnCancelarConfirmacao").onclick = () => fechar(false);
    document.getElementById("scBtnAceitarConfirmacao").onclick = () => fechar(true);
  });
}

function notificarSchoolControl(mensagem, tipo = "sucesso") {
  const anterior = document.getElementById("scToastAviso");
  if (anterior) anterior.remove();

  const corBorda = tipo === "erro" ? "#ef4444" : "#10b981";
  const corIcone = tipo === "erro" ? "#fca5a5" : "#6ee7b7";
  const simbolo = tipo === "erro" ? "✕" : "✓";

  const toast = document.createElement("div");
  toast.id = "scToastAviso";
  toast.style.cssText = `
    position: fixed; bottom: 24px; right: 24px; width: 360px; max-width: calc(100vw - 32px);
    background: linear-gradient(145deg, #0b1324, #080d18); border: 1px solid #1e3a5f;
    border-left: 4px solid ${corBorda}; border-radius: 12px; padding: 15px 18px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.6); color: #f8fafc;
    display: flex; align-items: center; gap: 12px; z-index: 99998;
    opacity: 0; transform: translateY(12px); transition: opacity 0.22s ease, transform 0.22s ease;
  `;

  toast.innerHTML = `
    <span style="color: ${corIcone}; font-weight: bold; font-size: 16px;">${simbolo}</span>
    <span style="font-size: 13.5px; color: #e2e8f0; line-height: 1.4;">${escaparHTML(mensagem)}</span>
  `;

  document.body.appendChild(toast);
  requestAnimationFrame(() => {
    toast.style.opacity = "1";
    toast.style.transform = "translateY(0)";
  });

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(12px)";
    setTimeout(() => toast.remove(), 220);
  }, 3400);
}

function atualizarIndicadorNuvem() {
  const badge = document.getElementById("badgeStatusNuvem");
  if (!badge) return;
  badge.textContent = firestoreConectado ? "● Firebase" : "● Local";
  badge.style.color = firestoreConectado ? "#6ee7b7" : "#fbbf24";
}

function atualizarTopbarInfo() {
  const dados = calcularMetricasDashboard();
  const elData = document.getElementById("topbarData");
  const elPico = document.getElementById("topbarPico");

  const diasSemana = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const diaSemana = diasSemana[new Date().getDay()];

  if (elData) elData.textContent = `Data: ${dados.hojeBR} (${diaSemana})`;
  if (elPico) {
    elPico.textContent = dados.picoQtd > 0
      ? `Horário de pico: ${dados.picoHorario} (${dados.picoQtd} reg.)`
      : "Horário de pico: —";
  }
}

let authListenerRegistrado = false;

function verificarSessaoAdmin() {
  const telaLogin = document.getElementById("telaLoginAdmin");
  const painel = document.getElementById("painelAdminPrincipal");
  if (!telaLogin || !painel) return;

  if (window.__MODO_ALUNO_QR__) {
    telaLogin.style.display = "none";
    painel.style.display = "none";
    return;
  }

  if (!temAuth()) {
    telaLogin.style.display = "flex";
    painel.style.display = "none";
    return;
  }

  if (authListenerRegistrado) return;
  authListenerRegistrado = true;

  const { onAuthStateChanged, signOut } = window.firebaseAuthSDK;
  onAuthStateChanged(window.firebaseAuth, async user => {
    if (!user) {
      pararEscutaFirestore();
      telaLogin.style.display = "flex";
      painel.style.display = "none";
      return;
    }

    const autorizado = await usuarioEhAdmin(user);
    if (!autorizado) {
      pararEscutaFirestore();
      await signOut(window.firebaseAuth);
      const erroBox = document.getElementById("erroLoginAdmin");
      if (erroBox) {
        erroBox.textContent = "Sua conta não possui permissão de administrador.";
        erroBox.style.display = "block";
      }
      telaLogin.style.display = "flex";
      painel.style.display = "none";
      return;
    }

    const erroBox = document.getElementById("erroLoginAdmin");
    if (erroBox) erroBox.style.display = "none";

    telaLogin.style.display = "none";
    painel.style.display = "grid";
    garantirOverlayDashboard();
    garantirSubModalDashboard();
    iniciarEscutaFirestore();
    atualizarIndicadorNuvem();
    atualizarTopbarInfo();
    atualizarResumo();
    abrirTela("inicio");
  });
}

document.getElementById("formLoginAdmin")?.addEventListener("submit", async function (event) {
  event.preventDefault();

  const emailDigitado = document.getElementById("emailAdmin").value.trim();
  const senhaDigitada = document.getElementById("senhaAdmin").value;
  const erroBox = document.getElementById("erroLoginAdmin");

  if (!temAuth()) {
    if (erroBox) {
      erroBox.textContent = "Firebase Auth não carregado.";
      erroBox.style.display = "block";
    }
    return;
  }

  try {
    const { signInWithEmailAndPassword } = window.firebaseAuthSDK;
    await signInWithEmailAndPassword(window.firebaseAuth, emailDigitado, senhaDigitada);
    if (erroBox) erroBox.style.display = "none";
  } catch {
    if (erroBox) {
      erroBox.textContent = "E-mail ou senha inválidos.";
      erroBox.style.display = "block";
    }
  }
});

async function sairDoPainel() {
  fecharSubModalDashboard();
  fecharOverlayDashboard();
  pararEscutaFirestore();
  if (temAuth()) {
    await window.firebaseAuthSDK.signOut(window.firebaseAuth);
  }
  const campoSenha = document.getElementById("senhaAdmin");
  if (campoSenha) campoSenha.value = "";
}

function abrirPaginaQrCode() {
  window.open(`${obterBaseUrlPainel()}/qrcode.html`, "_blank");
}

// ==========================================
// CADASTRO E REGISTRO AUTOMÁTICO DO ALUNO VIA QR CODE
// ==========================================

function mostrarStatusAlunoQR(msg, estilo = "sucesso") {
  const statusBox = document.getElementById("statusAlunoQR");
  if (!statusBox) return;
  statusBox.textContent = msg;
  statusBox.style.display = "block";

  if (estilo === "sucesso") {
    statusBox.style.background = "rgba(16, 185, 129, 0.14)";
    statusBox.style.border = "1px solid #10b981";
    statusBox.style.color = "#6ee7b7";
  } else if (estilo === "aviso") {
    statusBox.style.background = "rgba(245, 158, 11, 0.14)";
    statusBox.style.border = "1px solid #f59e0b";
    statusBox.style.color = "#fcd34d";
  } else {
    statusBox.style.background = "rgba(239, 68, 68, 0.14)";
    statusBox.style.border = "1px solid #ef4444";
    statusBox.style.color = "#fca5a5";
  }
}

function trocarAlunoSalvoQR() {
  localStorage.removeItem(CHAVE_ALUNO_SALVO_QR);
  const form = document.getElementById("formCadastroAlunoQR");
  const btnTrocar = document.getElementById("btnTrocarAlunoQR");
  const subtitulo = document.getElementById("subtituloAlunoQR");
  const statusBox = document.getElementById("statusAlunoQR");
  if (form) {
    form.reset();
    form.style.display = "block";
  }
  if (btnTrocar) btnTrocar.style.display = "none";
  if (subtitulo) subtitulo.textContent = "Cadastro e Registro do Aluno";
  if (statusBox) statusBox.style.display = "none";
}

async function processarRegistroAlunoQR({ nome, turma, cpfLimpo }, ehAutoRegistro = false) {
  if (!nome || !turma) {
    mostrarStatusAlunoQR("Preencha nome e turma.", "erro");
    return false;
  }

  if (!validarCPF(cpfLimpo)) {
    mostrarStatusAlunoQR("CPF inválido. Verifique os dígitos.", "erro");
    return false;
  }

  const params = new URLSearchParams(window.location.search);
  const chaveRecebida = params.get("chave") || CHAVE_QR_PADRAO;
  if (chaveRecebida !== CHAVE_QR_PADRAO) {
    mostrarStatusAlunoQR("QR Code inválido ou expirado.", "erro");
    return false;
  }

  const agora = new Date();
  const dia = dataDeHoje();
  const agoraMs = agora.getTime();
  const TEMPO_BLOQUEIO_MS = 2 * 60 * 1000; // 2 minutos
  const chaveCache = `sc_ultimo_reg_${dia}_${cpfLimpo}`;

  if (temFirestore()) {
    try {
      const { doc, getDoc } = window.firebaseFirestore;
      const snapBloqueio = await getDoc(doc(window.firebaseDB, COL_BLOQUEADOS_QR, cpfLimpo));
      if (snapBloqueio.exists()) {
        localStorage.removeItem(CHAVE_ALUNO_SALVO_QR);
        localStorage.removeItem(chaveCache);
        const form = document.getElementById("formCadastroAlunoQR");
        const btnTrocar = document.getElementById("btnTrocarAlunoQR");
        const subtitulo = document.getElementById("subtituloAlunoQR");
        if (form) {
          form.reset();
          form.style.display = "block";
        }
        if (btnTrocar) btnTrocar.style.display = "none";
        if (subtitulo) subtitulo.textContent = "Cadastro e Registro do Aluno";

        mostrarStatusAlunoQR(
          ehAutoRegistro
            ? "Acesso bloqueado: o seu cadastro foi removido do sistema pelo administrador."
            : "Acesso bloqueado: este CPF foi removido do sistema pelo administrador. Fale com a secretaria.",
          "erro"
        );
        return false;
      }
    } catch (err) {
      console.error("Erro ao verificar bloqueio do aluno:", err);
      mostrarStatusAlunoQR("Ocorreu um erro ao verificar o seu cadastro no sistema.", "erro");
      return false;
    }
  }

  let ultimoTipo = null;
  let ultimaHoraMs = 0;

  try {
    const salvo = JSON.parse(localStorage.getItem(chaveCache) || "null");
    if (salvo && salvo.tipo && salvo.timestamp) {
      ultimoTipo = salvo.tipo;
      ultimaHoraMs = Number(salvo.timestamp) || 0;
    }
  } catch {}

  const movsHojeCpf = movimentacoes
    .filter(m => m.dia === dia && limparCPF(m.cpfLimpo || m.cpf) === cpfLimpo)
    .sort((a, b) => new Date(b.dataHora || b.data_hora) - new Date(a.dataHora || a.data_hora));

  if (movsHojeCpf.length > 0) {
    const tsLista = new Date(movsHojeCpf[0].dataHora || movsHojeCpf[0].data_hora).getTime();
    if (tsLista > ultimaHoraMs) {
      ultimaHoraMs = tsLista;
      ultimoTipo = movsHojeCpf[0].tipo;
    }
  } else {
    localStorage.removeItem(chaveCache);
    ultimoTipo = null;
    ultimaHoraMs = 0;
  }

  if (ultimaHoraMs > 0) {
    const decorrido = agoraMs - ultimaHoraMs;
    if (decorrido < TEMPO_BLOQUEIO_MS) {
      const restanteSeg = Math.ceil((TEMPO_BLOQUEIO_MS - decorrido) / 1000);
      const min = Math.floor(restanteSeg / 60);
      const seg = String(restanteSeg % 60).padStart(2, "0");
      mostrarStatusAlunoQR(
        `${ultimoTipo} já registada para ${nome}! Aguarde ${min}:${seg} para registar novamente.`,
        "aviso"
      );
      return false;
    }
  }

  const tipo = ultimoTipo === "Entrada" ? "Saída" : "Entrada";
  const cpfFormatado = formatarCPF(cpfLimpo);
  const agoraIso = agora.toISOString();
  const idDocMov = `${dia}_${cpfLimpo}_${tipo}_${agoraMs}`;

  const alunoExistente = alunos.find(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo);
  const novoAluno = {
    id: alunoExistente?.id || cpfLimpo,
    nome,
    turma,
    cpf: cpfFormatado,
    cpfLimpo
  };

  const novaMov = {
    id: idDocMov,
    alunoId: novoAluno.id,
    cpf: cpfFormatado,
    cpfLimpo,
    nome,
    turma,
    tipo,
    dataHora: agoraIso,
    dia
  };

  try {
    if (temFirestore()) {
      const { doc, setDoc } = window.firebaseFirestore;
      const db = window.firebaseDB;

      await setDoc(doc(db, COL_ALUNOS, cpfLimpo), {
        id: novoAluno.id,
        nome: novoAluno.nome,
        turma: novoAluno.turma,
        cpf: novoAluno.cpf,
        cpf_limpo: cpfLimpo,
        origem: "qrcode",
        atualizado_em: agoraIso
      }, { merge: true });

      await setDoc(doc(db, COL_MOVIMENTACOES, idDocMov), {
        id: idDocMov,
        aluno_id: novoAluno.id,
        cpf: cpfFormatado,
        cpf_limpo: cpfLimpo,
        nome,
        turma,
        tipo,
        data_hora: agoraIso,
        dia,
        chave_qr: chaveRecebida
      });
    } else {
      const idx = alunos.findIndex(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo);
      if (idx >= 0) alunos[idx] = novoAluno;
      else alunos.push(novoAluno);
      salvarAlunosLocal();

      movimentacoes.unshift(novaMov);
      salvarMovimentacoesLocal();
    }

    localStorage.setItem(CHAVE_ALUNO_SALVO_QR, JSON.stringify({ nome, turma, cpfLimpo }));
    localStorage.setItem(chaveCache, JSON.stringify({ tipo, timestamp: agoraMs }));

    const form = document.getElementById("formCadastroAlunoQR");
    const btnTrocar = document.getElementById("btnTrocarAlunoQR");
    const subtitulo = document.getElementById("subtituloAlunoQR");
    if (form) form.style.display = "none";
    if (btnTrocar) btnTrocar.style.display = "block";
    if (subtitulo) subtitulo.textContent = `${nome} • ${turma}`;

    mostrarStatusAlunoQR(
      tipo === "Entrada" ? `✓ Entrada liberada para ${nome}!` : `✓ Saída registada para ${nome}!`,
      "sucesso"
    );
    return true;
  } catch (err) {
    console.error("Erro ao registrar aluno via QR:", err);
    mostrarStatusAlunoQR("Ocorreu um erro ao registar no sistema. Tente novamente.", "erro");
    return false;
  }
}

async function registrarAlunoViaQR(event) {
  event.preventDefault();
  const nome = document.getElementById("nomeAlunoQR")?.value.trim() || "";
  const turma = document.getElementById("turmaAlunoQR")?.value.trim() || "";
  const cpfLimpo = limparCPF(document.getElementById("cpfAlunoQR")?.value || "");
  await processarRegistroAlunoQR({ nome, turma, cpfLimpo }, false);
}

function iniciarAutoRegistroAlunoQR() {
  if (!window.__MODO_ALUNO_QR__) return;

  let salvo = null;
  try {
    salvo = JSON.parse(localStorage.getItem(CHAVE_ALUNO_SALVO_QR) || "null");
  } catch {}

  if (!salvo || !salvo.cpfLimpo) return;

  const form = document.getElementById("formCadastroAlunoQR");
  const btnTrocar = document.getElementById("btnTrocarAlunoQR");
  const subtitulo = document.getElementById("subtituloAlunoQR");
  if (form) form.style.display = "none";
  if (btnTrocar) btnTrocar.style.display = "block";
  if (subtitulo) subtitulo.textContent = `${salvo.nome} • ${salvo.turma}`;

  processarRegistroAlunoQR(salvo, true);
}

window.addEventListener("schoolcontrol:firebase-ready", iniciarAutoRegistroAlunoQR);

// ==========================================
// MODAL: MUDAR SENHA DE ADMIN (FIREBASE AUTH)
// ==========================================

function abrirModalMudarSenha() {
  const modal = document.getElementById("modalMudarSenha");
  const formAntiga = document.getElementById("formVerificarSenhaAntiga");
  const formNova = document.getElementById("formDefinirNovaSenha");
  const erroModal = document.getElementById("erroModalSenha");
  const subtitulo = document.getElementById("subtituloModalSenha");

  if (!modal) return;

  erroModal.style.display = "none";
  erroModal.textContent = "";
  subtitulo.textContent = "Confirme sua senha atual para liberar a alteração.";

  document.getElementById("senhaAntigaInput").value = "";
  document.getElementById("novaSenhaModal").value = "";
  document.getElementById("confirmarNovaSenhaModal").value = "";

  formAntiga.style.display = "block";
  formNova.style.display = "none";
  modal.style.display = "flex";
  document.getElementById("senhaAntigaInput").focus();
}

function fecharModalMudarSenha() {
  const modal = document.getElementById("modalMudarSenha");
  if (modal) modal.style.display = "none";
}

document.getElementById("formVerificarSenhaAntiga")?.addEventListener("submit", async function (event) {
  event.preventDefault();

  const senhaDigitada = document.getElementById("senhaAntigaInput").value;
  const erroModal = document.getElementById("erroModalSenha");
  const user = window.firebaseAuth?.currentUser;

  if (!user || !user.email || !temAuth()) {
    erroModal.textContent = "Sessão expirada. Faça login novamente.";
    erroModal.style.display = "block";
    return;
  }

  try {
    const { EmailAuthProvider, reauthenticateWithCredential } = window.firebaseAuthSDK;
    const cred = EmailAuthProvider.credential(user.email, senhaDigitada);
    await reauthenticateWithCredential(user, cred);

    erroModal.style.display = "none";
    document.getElementById("subtituloModalSenha").textContent = "Senha verificada! Preencha a nova senha abaixo.";
    const campoEmail = document.getElementById("novoEmailModal");
    if (campoEmail) {
      campoEmail.value = user.email;
      campoEmail.readOnly = true;
    }

    document.getElementById("formVerificarSenhaAntiga").style.display = "none";
    document.getElementById("formDefinirNovaSenha").style.display = "block";
    document.getElementById("novaSenhaModal").focus();
  } catch {
    erroModal.textContent = "Senha antiga incorreta. Tente novamente.";
    erroModal.style.display = "block";
  }
});

document.getElementById("formDefinirNovaSenha")?.addEventListener("submit", async function (event) {
  event.preventDefault();

  const novaSenha = document.getElementById("novaSenhaModal").value;
  const confirmarSenha = document.getElementById("confirmarNovaSenhaModal").value;
  const erroModal = document.getElementById("erroModalSenha");
  const user = window.firebaseAuth?.currentUser;

  if (!user || !temAuth()) {
    erroModal.textContent = "Sessão expirada. Faça login novamente.";
    erroModal.style.display = "block";
    return;
  }

  if (!novaSenha || novaSenha.length < 6) {
    erroModal.textContent = "A nova senha deve ter pelo menos 6 caracteres.";
    erroModal.style.display = "block";
    return;
  }

  if (novaSenha !== confirmarSenha) {
    erroModal.textContent = "A nova senha e a confirmação não coincidem.";
    erroModal.style.display = "block";
    return;
  }

  try {
    const { updatePassword } = window.firebaseAuthSDK;
    await updatePassword(user, novaSenha);
    fecharModalMudarSenha();
    notificarSchoolControl("Senha de administrador alterada com sucesso!");
  } catch {
    erroModal.textContent = "Não foi possível atualizar a senha. Entre novamente e tente de novo.";
    erroModal.style.display = "block";
  }
});

// ==========================================
// CONTADORES, NAVEGAÇÃO E RESUMO
// ==========================================

function atualizarResumo() {
  const totalAlunos = document.getElementById("totalAlunos");
  const totalEntradas = document.getElementById("totalEntradas");
  const totalSaidas = document.getElementById("totalSaidas");

  const hoje = dataDeHoje();
  const registrosHoje = movimentacoes.filter(item => item.dia === hoje);

  if (totalAlunos) totalAlunos.textContent = alunos.length;
  if (totalEntradas) totalEntradas.textContent = registrosHoje.filter(item => item.tipo === "Entrada").length;
  if (totalSaidas) totalSaidas.textContent = registrosHoje.filter(item => item.tipo === "Saída").length;
}

function atualizarBotoesAtivos(tela) {
  document.querySelectorAll(".admin-nav button").forEach(btn => {
    const onclickAttr = btn.getAttribute("onclick") || "";
    btn.classList.toggle("ativo", onclickAttr.includes(`'${tela}'`));
  });
}

function controlarVisibilidadeResumo(tela) {
  const resumo = document.querySelector(".resumo");
  if (!resumo) return;
  resumo.style.display = tela === "historico" ? "grid" : "none";
}

function abrirTela(tela) {
  atualizarTopbarInfo();

  if (tela === "dashboard") {
    garantirOverlayDashboard();
    garantirSubModalDashboard();
    telaAtualAdmin = "dashboard";
    dashboardOverlayAberto = true;
    document.getElementById("dashboardOverlay").style.display = "flex";
    mostrarTelaDashboard();
    return;
  }

  fecharOverlayDashboard();
  telaAtualAdmin = tela;
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  atualizarBotoesAtivos(tela);
  controlarVisibilidadeResumo(tela);

  if (tela === "inicio") mostrarTelaInicio();
  else if (tela === "alunos") mostrarTelaAlunos();
  else if (tela === "excluidos") mostrarTelaExcluidos();
  else if (tela === "entrada") mostrarTelaMovimentacao();
  else if (tela === "historico") mostrarHistorico();
}

// ==========================================
// CÁLCULOS DE MÉTRICAS DO DASHBOARD
// ==========================================

function calcularMetricasDashboard() {
  const hoje = dataDeHoje();
  const hojeBR = new Date().toLocaleDateString("pt-BR");
  const movsHoje = movimentacoes.filter(m => m.dia === hoje || m.dia === hojeBR);

  const ordenadas = [...movsHoje].sort(
    (a, b) => new Date(a.dataHora || a.data_hora) - new Date(b.dataHora || b.data_hora)
  );

  const estadoPorAluno = {};
  const contagemHoras = {};
  const seriesPorHora = {};
  for (let h = 7; h <= 18; h++) {
    seriesPorHora[h] = { entradas: 0, saidas: 0 };
  }

  let entradasHoje = 0;
  let saidasHoje = 0;

  ordenadas.forEach(m => {
    const chave = limparCPF(m.cpfLimpo || m.cpf_limpo || m.cpf) || m.alunoId || m.aluno_id || m.nome;
    const dataObj = new Date(m.dataHora || m.data_hora);
    const horaNum = dataObj.getHours();
    const horaCheia = `${String(horaNum).padStart(2, "0")}:00`;
    contagemHoras[horaCheia] = (contagemHoras[horaCheia] || 0) + 1;

    if (seriesPorHora[horaNum]) {
      if (m.tipo === "Entrada") seriesPorHora[horaNum].entradas++;
      else if (m.tipo === "Saída") seriesPorHora[horaNum].saidas++;
    }

    if (m.tipo === "Entrada") {
      entradasHoje++;
      estadoPorAluno[chave] = {
        presente: true, saiu: false, nome: m.nome,
        turma: m.turma || "Sem turma", cpf: m.cpf || "", ultimaHora: dataObj
      };
    } else if (m.tipo === "Saída") {
      saidasHoje++;
      estadoPorAluno[chave] = {
        presente: false, saiu: true, nome: m.nome,
        turma: m.turma || "Sem turma", cpf: m.cpf || "", ultimaHora: dataObj
      };
    }
  });

  const listaPresentes = Object.values(estadoPorAluno)
    .filter(item => item.presente)
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR"));

  const presentesAgora = listaPresentes.length;
  const jaSairamHoje = Object.values(estadoPorAluno).filter(item => item.saiu).length;
  const totalCadastrados = alunos.length;
  const comRegistroHoje = Object.keys(estadoPorAluno).length;
  const semRegistroHoje = Math.max(0, totalCadastrados - comRegistroHoje);

  let picoHorario = "—";
  let picoQtd = 0;
  Object.entries(contagemHoras).forEach(([hora, qtd]) => {
    if (qtd > picoQtd) {
      picoQtd = qtd;
      picoHorario = hora;
    }
  });

  const porTurma = {};
  alunos.forEach(aluno => {
    const turma = (aluno.turma || "Sem turma").trim();
    if (!porTurma[turma]) {
      porTurma[turma] = { total: 0, presentes: 0, sairam: 0, ausentes: 0 };
    }
    porTurma[turma].total++;

    const chave = limparCPF(aluno.cpfLimpo || aluno.cpf) || aluno.id || aluno.nome;
    const st = estadoPorAluno[chave];
    if (st?.presente) porTurma[turma].presentes++;
    else if (st?.saiu) porTurma[turma].sairam++;
    else porTurma[turma].ausentes++;
  });

  let turmaDestaque = "—";
  let melhorPct = -1;
  Object.entries(porTurma).forEach(([nomeTurma, info]) => {
    if (info.total > 0) {
      const pct = Math.round((info.presentes / info.total) * 100);
      if (pct > melhorPct) {
        melhorPct = pct;
        turmaDestaque = `${nomeTurma} (${pct}%)`;
      }
    }
  });

  return {
    hoje, hojeBR, movsHoje, presentesAgora, listaPresentes,
    jaSairamHoje, semRegistroHoje, entradasHoje, saidasHoje,
    totalCadastrados, picoHorario, picoQtd, porTurma,
    seriesPorHora, turmaDestaque
  };
}

// ==========================================
// TELA INÍCIO (INTACTA)
// ==========================================

function mostrarTelaInicio() {
  telaAtualAdmin = "inicio";
  const area = document.getElementById("areaConteudo");
  if (!area) return;
  area.innerHTML = "";
}

// ==========================================
// DASHBOARD OPERACIONAL (OVERLAY)
// ==========================================

function atualizarFiltrosDashboard(campo, valor) {
  if (campo === "busca") filtroDashboardBusca = valor;
  if (campo === "tipo") filtroDashboardTipo = valor;
  if (campo === "turma") filtroDashboardTurma = valor;
  if (campo === "limite") limiteFeedDashboard = Number(valor) || 5;
  renderizarConteudoFeedDashboard();
}

function renderizarConteudoFeedDashboard() {
  const container = document.getElementById("dashboardFeedContainer");
  if (!container) return;

  const termo = filtroDashboardBusca.trim().toLowerCase();
  const termoDigitos = limparCPF(termo);

  const filtrados = movimentacoes
    .filter(m => {
      if (filtroDashboardTipo !== "todos" && m.tipo !== filtroDashboardTipo) return false;
      if (filtroDashboardTurma !== "todas" && (m.turma || "Sem turma").trim() !== filtroDashboardTurma) return false;
      if (termo) {
        const bateNome = (m.nome || "").toLowerCase().includes(termo);
        const bateTurma = (m.turma || "").toLowerCase().includes(termo);
        const bateCpf = termoDigitos.length > 0 && limparCPF(m.cpfLimpo || m.cpf).includes(termoDigitos);
        if (!bateNome && !bateTurma && !bateCpf) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.dataHora || b.data_hora) - new Date(a.dataHora || a.data_hora))
    .slice(0, limiteFeedDashboard);

  if (filtrados.length === 0) {
    container.innerHTML = `<small style="color: #94a3b8;">Nenhuma movimentação encontrada.</small>`;
    return;
  }

  container.innerHTML = filtrados.map(m => {
    const isEntrada = m.tipo === "Entrada";
    const dataObj = new Date(m.dataHora || m.data_hora);
    const hora = dataObj.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const dataCurta = dataObj.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

    return `
      <div class="list-item-row">
        <div style="display: flex; align-items: center; gap: 9px; min-width: 0;">
          <span style="color: ${isEntrada ? "#34d399" : "#fbbf24"}; font-weight: 700;">${isEntrada ? "↑" : "↓"}</span>
          <div style="min-width: 0;">
            <strong style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparHTML(m.nome)}</strong>
            <small>${isEntrada ? "Entrada registrada" : "Saída registrada"} • ${escaparHTML(m.turma || "Sem turma")}</small>
          </div>
        </div>
        <div style="text-align: right; flex-shrink: 0;">
          <div style="font-size: 11.5px; color: #e2e8f0; font-weight: 600;">${escaparHTML(hora)}</div>
          <div style="font-size: 10.5px; color: #64748b;">${escaparHTML(dataCurta)}</div>
        </div>
      </div>
    `;
  }).join("");
}

function renderizarGraficoHorasSVG(seriesPorHora) {
  const horas = Object.keys(seriesPorHora).map(Number).sort((a, b) => a - b);
  let maxVal = 1;
  horas.forEach(h => {
    maxVal = Math.max(maxVal, seriesPorHora[h].entradas, seriesPorHora[h].saidas);
  });

  const width = 620;
  const height = 175;
  const padLeft = 30;
  const padBottom = 26;
  const chartH = height - padBottom - 12;
  const stepX = (width - padLeft - 10) / horas.length;

  const barras = horas.map((h, i) => {
    const xBase = padLeft + i * stepX;
    const ent = seriesPorHora[h].entradas;
    const sai = seriesPorHora[h].saidas;
    const hEnt = Math.round((ent / maxVal) * chartH);
    const hSai = Math.round((sai / maxVal) * chartH);
    const barW = Math.max(5, Math.min(11, stepX * 0.28));

    return `
      <rect x="${xBase}" y="${12 + chartH - hEnt}" width="${barW}" height="${hEnt}" rx="2" fill="#3b82f6" />
      <rect x="${xBase + barW + 2}" y="${12 + chartH - hSai}" width="${barW}" height="${hSai}" rx="2" fill="#f59e0b" />
      <text x="${xBase + barW}" y="${height - 7}" text-anchor="middle" fill="#94a3b8" font-size="10">${String(h).padStart(2, "0")}h</text>
    `;
  }).join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: auto; display: block;">
      <line x1="${padLeft}" y1="${12 + chartH}" x2="${width - 6}" y2="${12 + chartH}" stroke="#1e3352" stroke-width="1" />
      <text x="0" y="20" fill="#64748b" font-size="10">${maxVal}</text>
      <text x="0" y="${12 + chartH}" fill="#64748b" font-size="10">0</text>
      ${barras}
    </svg>
  `;
}

function mostrarTelaDashboard() {
  garantirOverlayDashboard();
  const area = document.getElementById("conteudoOverlayDashboard");
  if (!area) return;

  const dados = calcularMetricasDashboard();
  const taxaPresenca = dados.totalCadastrados > 0
    ? Math.round((dados.presentesAgora / dados.totalCadastrados) * 100)
    : 0;
  const taxaEntrada = dados.totalCadastrados > 0
    ? Math.round((dados.entradasHoje / dados.totalCadastrados) * 100)
    : 0;
  const taxaSaida = dados.entradasHoje > 0
    ? Math.round((dados.saidasHoje / dados.entradasHoje) * 100)
    : 0;

  const turmasNomes = Object.keys(dados.porTurma).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const opcoesTurma = turmasNomes
    .map(t => `<option value="${escaparHTML(t)}" ${filtroDashboardTurma === t ? "selected" : ""}>${escaparHTML(t)}</option>`)
    .join("");

  const turmasHtml = turmasNomes.length === 0
    ? `<small style="color: #94a3b8;">Cadastre alunos para ver a ocupação por turma.</small>`
    : turmasNomes.map(turma => {
      const info = dados.porTurma[turma];
      const pct = info.total > 0 ? Math.round((info.presentes / info.total) * 100) : 0;
      return `
        <div class="turma-row">
          <div class="turma-row-top">
            <span>${escaparHTML(turma)}</span>
            <strong style="color: #60a5fa;">${pct}%</strong>
          </div>
          <div class="turma-bar">
            <div class="turma-bar-fill" style="width: ${pct}%;"></div>
          </div>
        </div>
      `;
    }).join("");

  const presentesHtml = dados.listaPresentes.length === 0
    ? `<small style="color: #94a3b8;">Nenhum aluno presente no momento.</small>`
    : dados.listaPresentes.map(p => {
      const horaEntrada = p.ultimaHora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      return `
        <div class="list-item-row">
          <div>
            <strong>${escaparHTML(p.nome)}</strong>
            <small>${escaparHTML(p.turma)}</small>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="pill-escola">NA ESCOLA</span>
            <small>${escaparHTML(horaEntrada)}</small>
          </div>
        </div>
      `;
    }).join("");

  area.innerHTML = `
    <div class="dash-header">
      <h1>Visão Geral da Escola</h1>
      <p>Acompanha em tempo real a frequência e movimentações dos alunos.</p>
    </div>

    <div class="dash-actions">
      <button type="button" class="btn-dash-primary" onclick="abrirSubModalCadastroDashboard()">+ Cadastrar aluno</button>
      <button type="button" onclick="abrirSubModalMovimentacaoDashboard()">⇄ Entrada / Saída manual</button>
      <button type="button" onclick="exportarCsvHojeAdmin()">↓ Baixar CSV hoje (${dados.movsHoje.length})</button>
      <button type="button" onclick="exportarCsvCompleto()">📄 Baixar CSV completo (${movimentacoes.length})</button>
    </div>

    <div class="dash-kpis">
      <div class="kpi-card kpi-blue">
        <span class="kpi-label">Presentes agora</span>
        <div class="kpi-value">${dados.presentesAgora}</div>
        <span class="kpi-sub">↑ ${taxaPresenca}% da base total</span>
      </div>
      <div class="kpi-card kpi-green">
        <span class="kpi-label">Entradas hoje</span>
        <div class="kpi-value">${dados.entradasHoje}</div>
        <span class="kpi-sub">↑ ${taxaEntrada}% da base cadastrada</span>
      </div>
      <div class="kpi-card kpi-amber">
        <span class="kpi-label">Saídas hoje</span>
        <div class="kpi-value">${dados.saidasHoje}</div>
        <span class="kpi-sub">${taxaSaida}% das entradas de hoje</span>
      </div>
      <div class="kpi-card kpi-slate">
        <span class="kpi-label">Sem registro hoje</span>
        <div class="kpi-value">${dados.semRegistroHoje}</div>
        <span class="kpi-sub">Ausentes ou ainda não chegaram</span>
      </div>
    </div>

    <div class="dash-grid-3">
      <div class="dash-panel">
        <div class="dash-panel-head">
          <h3>Presença por Turma</h3>
          <span>${turmasNomes.length} turma(s)</span>
        </div>
        <div class="dash-scroll">${turmasHtml}</div>
      </div>

      <div class="dash-panel">
        <div class="dash-panel-head">
          <h3>Alunos Presentes Agora</h3>
          <span class="pill-escola">${dados.presentesAgora} ATIVO(S)</span>
        </div>
        <div class="dash-scroll">${presentesHtml}</div>
      </div>

      <div class="dash-panel">
        <div class="dash-panel-head">
          <h3>Feed de Movimentações</h3>
          <span class="pill-escola">● AO VIVO</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
          <input type="text" value="${escaparHTML(filtroDashboardBusca)}" oninput="atualizarFiltrosDashboard('busca', this.value)" placeholder="Buscar..." style="padding: 6px 9px; border-radius: 7px; border: 1px solid #263f63; background: #070e1c; color: #f8fafc; font-size: 12px;">
          <select onchange="atualizarFiltrosDashboard('tipo', this.value)" style="padding: 6px 8px; border-radius: 7px; border: 1px solid #263f63; background: #070e1c; color: #f8fafc; font-size: 12px;">
            <option value="todos" ${filtroDashboardTipo === "todos" ? "selected" : ""}>Todos</option>
            <option value="Entrada" ${filtroDashboardTipo === "Entrada" ? "selected" : ""}>Entradas</option>
            <option value="Saída" ${filtroDashboardTipo === "Saída" ? "selected" : ""}>Saídas</option>
          </select>
          <select onchange="atualizarFiltrosDashboard('turma', this.value)" style="padding: 6px 8px; border-radius: 7px; border: 1px solid #263f63; background: #070e1c; color: #f8fafc; font-size: 12px;">
            <option value="todas" ${filtroDashboardTurma === "todas" ? "selected" : ""}>Turmas</option>
            ${opcoesTurma}
          </select>
          <select onchange="atualizarFiltrosDashboard('limite', this.value)" style="padding: 6px 8px; border-radius: 7px; border: 1px solid #263f63; background: #070e1c; color: #f8fafc; font-size: 12px;">
            <option value="5" ${limiteFeedDashboard === 5 ? "selected" : ""}>5 itens</option>
            <option value="10" ${limiteFeedDashboard === 10 ? "selected" : ""}>10 itens</option>
            <option value="20" ${limiteFeedDashboard === 20 ? "selected" : ""}>20 itens</option>
          </select>
        </div>
        <div id="dashboardFeedContainer" class="dash-scroll"></div>
      </div>
    </div>

    <div class="dash-grid-bottom">
      <div class="dash-panel">
        <div class="dash-panel-head">
          <h3>Movimentações ao Longo do Dia</h3>
          <span style="display: flex; gap: 12px; font-size: 11.5px;">
            <span style="color: #60a5fa;">● Entradas</span>
            <span style="color: #fbbf24;">● Saídas</span>
          </span>
        </div>
        ${renderizarGraficoHorasSVG(dados.seriesPorHora)}
      </div>

      <div class="dash-panel">
        <div class="dash-panel-head">
          <h3>Destaques do Dia</h3>
        </div>
        <div class="destaque-row">
          <span>Horário de pico</span>
          <strong>${escaparHTML(dados.picoHorario)}${dados.picoQtd > 0 ? ` (${dados.picoQtd} reg.)` : ""}</strong>
        </div>
        <div class="destaque-row">
          <span>Turma com mais presença</span>
          <strong>${escaparHTML(dados.turmaDestaque)}</strong>
        </div>
        <div class="destaque-row">
          <span>Total de movimentações</span>
          <strong>${movimentacoes.length}</strong>
        </div>
      </div>
    </div>
  `;

  renderizarConteudoFeedDashboard();
}

// ==========================================
// SUB-OVERLAYS DO DASHBOARD
// ==========================================

function abrirSubModalCadastroDashboard() {
  garantirSubModalDashboard();
  const modal = document.getElementById("modalAcaoDashboardOverlay");
  const titulo = document.getElementById("tituloSubModalDashboard");
  const corpo = document.getElementById("conteudoSubModalDashboard");
  if (!modal || !corpo) return;

  if (titulo) titulo.textContent = "SchoolControl • Cadastrar aluno";
  subModalDashboardAberto = true;
  modal.style.display = "flex";

  corpo.innerHTML = `
    <form id="formCadastroAlunoDashboard" style="display: flex; flex-direction: column; gap: 12px;">
      <label style="font-size: 12.5px; color: #cbd5e1;">Nome completo</label>
      <input id="dashNomeAluno" type="text" required placeholder="Ex: João Silva" style="padding: 11px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #fff;">
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
        <div>
          <label style="font-size: 12.5px; color: #cbd5e1; display: block; margin-bottom: 6px;">CPF</label>
          <input id="dashCpfAluno" type="text" required maxlength="14" placeholder="000.000.000-00" style="width: 100%; padding: 11px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #fff;">
        </div>
        <div>
          <label style="font-size: 12.5px; color: #cbd5e1; display: block; margin-bottom: 6px;">Turma</label>
          <input id="dashTurmaAluno" type="text" required placeholder="Ex: 3º Ano A" style="width: 100%; padding: 11px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #fff;">
        </div>
      </div>
      <div class="modal-acoes">
        <button type="button" class="btn-sec" onclick="fecharSubModalDashboard()">Cancelar</button>
        <button type="submit" class="btn-pri">+ Salvar aluno</button>
      </div>
    </form>
  `;

  document.getElementById("dashCpfAluno")?.addEventListener("input", e => {
    e.target.value = formatarCPF(e.target.value);
  });

  document.getElementById("formCadastroAlunoDashboard")?.addEventListener("submit", async e => {
    e.preventDefault();
    const nome = document.getElementById("dashNomeAluno").value.trim();
    const cpfLimpo = limparCPF(document.getElementById("dashCpfAluno").value);
    const turma = document.getElementById("dashTurmaAluno").value.trim();

    if (!nome || !turma) return notificarSchoolControl("Preencha nome e turma.", "erro");
    if (!validarCPF(cpfLimpo)) return notificarSchoolControl("CPF inválido.", "erro");
    if (alunos.some(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo)) {
      return notificarSchoolControl("Já existe um aluno com este CPF.", "erro");
    }

    const novoAluno = {
      id: (crypto?.randomUUID ? crypto.randomUUID() : cpfLimpo),
      nome, turma, cpf: formatarCPF(cpfLimpo), cpfLimpo
    };

    if (temFirestore()) {
      try {
        const { doc, setDoc, deleteDoc } = window.firebaseFirestore;
        await deleteDoc(doc(window.firebaseDB, COL_BLOQUEADOS_QR, cpfLimpo)).catch(() => {});
        await setDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo), {
          id: novoAluno.id, nome: novoAluno.nome, turma: novoAluno.turma, cpf: novoAluno.cpf, cpf_limpo: cpfLimpo
        }, { merge: true });
      } catch {
        return notificarSchoolControl("Falha ao salvar no Firestore.", "erro");
      }
    }

    alunos.push(novoAluno);
    alunosBloqueados = alunosBloqueados.filter(a => a.cpfLimpo !== cpfLimpo);
    salvarAlunosLocal();
    atualizarResumo();
    notificarSchoolControl(`Aluno ${nome} cadastrado!`);
    fecharSubModalDashboard();
  });
}

function abrirSubModalMovimentacaoDashboard() {
  garantirSubModalDashboard();
  const modal = document.getElementById("modalAcaoDashboardOverlay");
  const titulo = document.getElementById("tituloSubModalDashboard");
  const corpo = document.getElementById("conteudoSubModalDashboard");
  if (!modal || !corpo) return;

  if (titulo) titulo.textContent = "SchoolControl • Entrada / Saída manual";
  subModalDashboardAberto = true;
  modal.style.display = "flex";

  const opcoes = alunos
    .slice()
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(a => `<option value="${escaparHTML(limparCPF(a.cpfLimpo || a.cpf))}">${escaparHTML(a.nome)} — ${escaparHTML(a.turma)}</option>`)
    .join("");

  corpo.innerHTML = alunos.length === 0
    ? `<p style="color: #94a3b8; font-size: 14px;">Cadastre pelo menos um aluno antes de registrar movimentações.</p>`
    : `
      <div style="display: flex; flex-direction: column; gap: 16px;">
        <select id="dashSelectAlunoMov" style="width: 100%; padding: 11px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #fff;">
          ${opcoes}
        </select>
        <div style="display: flex; gap: 12px;">
          <button type="button" onclick="registrarMovDashboard('Entrada')" style="flex: 1; background: #059669; color: #fff; border: 1px solid #10b981; padding: 11px; border-radius: 8px; font-weight: 700; cursor: pointer;">Registrar Entrada</button>
          <button type="button" onclick="registrarMovDashboard('Saída')" style="flex: 1; background: #d97706; color: #fff; border: 1px solid #f59e0b; padding: 11px; border-radius: 8px; font-weight: 700; cursor: pointer;">Registrar Saída</button>
        </div>
      </div>
    `;
}

async function registrarMovDashboard(tipo) {
  const select = document.getElementById("dashSelectAlunoMov");
  const cpfLimpo = limparCPF(select?.value);
  const aluno = alunos.find(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo);
  if (!aluno) return notificarSchoolControl("Selecione um aluno válido.", "erro");

  const agora = new Date();
  const dia = dataDeHoje();
  const idDoc = `${dia}_${cpfLimpo}_${tipo}_${agora.getTime()}`;
  const novaMov = {
    id: idDoc, alunoId: aluno.id || cpfLimpo, cpf: formatarCPF(cpfLimpo), cpfLimpo,
    nome: aluno.nome, turma: aluno.turma, tipo, dataHora: agora.toISOString(), dia
  };

  if (temFirestore()) {
    try {
      const { doc, setDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, idDoc), {
        id: idDoc, aluno_id: novaMov.alunoId, cpf: novaMov.cpf, cpf_limpo: cpfLimpo,
        nome: novaMov.nome, turma: novaMov.turma, tipo: novaMov.tipo, data_hora: novaMov.dataHora, dia: novaMov.dia
      });
    } catch {
      return notificarSchoolControl("Falha ao registrar no Firestore.", "erro");
    }
  }

  movimentacoes.unshift(novaMov);
  salvarMovimentacoesLocal();
  atualizarResumo();
  notificarSchoolControl(`${tipo} de ${aluno.nome} registrada!`);
  fecharSubModalDashboard();
}

function exportarCsvHojeAdmin() {
  const { movsHoje, hoje } = calcularMetricasDashboard();
  if (movsHoje.length === 0) {
    notificarSchoolControl("Não há movimentações hoje para exportar.", "erro");
    return;
  }

  const escaparCSV = valor => `"${String(valor ?? "").replace(/"/g, '""')}"`;
  const linhas = [
    ["Aluno", "CPF", "Turma", "Movimentação", "Data e horário"],
    ...movsHoje.map(item => [
      item.nome, item.cpf || "", item.turma, item.tipo,
      new Date(item.dataHora || item.data_hora).toLocaleString("pt-BR")
    ])
  ];

  const csv = "\uFEFF" + linhas.map(l => l.map(escaparCSV).join(";")).join("\n");
  const arquivo = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = `schoolcontrol-hoje-${hoje}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  notificarSchoolControl("CSV de hoje exportado com sucesso!");
}

// ==========================================
// TELAS DE ALUNOS, EXCLUÍDOS, MOVIMENTAÇÃO E HISTÓRICO
// ==========================================

function mostrarTelaAlunos() {
  telaAtualAdmin = "alunos";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  area.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 18px;">
      <div>
        <h2 style="margin-bottom: 4px;">Gerenciar Alunos</h2>
        <p style="font-size: 13.5px; color: #94a3b8;">Cadastre, pesquise ou remova alunos.</p>
      </div>
      <button type="button" onclick="excluirTodosAlunos()" style="background: rgba(220, 38, 38, 0.16); color: #fca5a5; border: 1px solid #ef4444; padding: 9px 14px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;">
        Excluir todos os alunos
      </button>
    </div>

    <form id="formCadastroAluno" style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px; margin-bottom: 20px;">
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px;">
        <div>
          <label style="display: block; font-size: 12px; color: #94a3b8; margin-bottom: 5px;">Nome completo</label>
          <input id="nomeAluno" type="text" required placeholder="Ex: João Silva" style="width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #f8fafc;">
        </div>
        <div>
          <label style="display: block; font-size: 12px; color: #94a3b8; margin-bottom: 5px;">CPF</label>
          <input id="cpfAluno" type="text" required maxlength="14" placeholder="000.000.000-00" style="width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #f8fafc;">
        </div>
        <div>
          <label style="display: block; font-size: 12px; color: #94a3b8; margin-bottom: 5px;">Turma</label>
          <input id="turmaAluno" type="text" required placeholder="Ex: 3º Ano A" style="width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #f8fafc;">
        </div>
      </div>
      <div style="margin-top: 14px; display: flex; justify-content: flex-end;">
        <button type="submit" class="btn-pri">+ Salvar aluno</button>
      </div>
    </form>

    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 14px;">
        <h3 style="margin: 0; font-size: 16px;">Lista de alunos (<span id="qtdListaAlunos">${alunos.length}</span>)</h3>
        <input id="buscaAluno" type="text" placeholder="Buscar por nome, CPF ou turma..." style="padding: 8px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; min-width: 240px;">
      </div>
      <div id="listaAlunosContainer" style="display: flex; flex-direction: column; gap: 10px;"></div>
    </div>
  `;

  document.getElementById("cpfAluno")?.addEventListener("input", e => { e.target.value = formatarCPF(e.target.value); });
  document.getElementById("buscaAluno")?.addEventListener("input", atualizarListaAlunos);
  document.getElementById("formCadastroAluno")?.addEventListener("submit", cadastrarAluno);
  atualizarListaAlunos();
}

function atualizarListaAlunos() {
  const container = document.getElementById("listaAlunosContainer");
  const qtd = document.getElementById("qtdListaAlunos");
  const termo = (document.getElementById("buscaAluno")?.value || "").trim().toLowerCase();
  if (!container) return;

  const filtrados = alunos
    .filter(a =>
      a.nome.toLowerCase().includes(termo) ||
      (a.turma || "").toLowerCase().includes(termo) ||
      (a.cpf || "").includes(termo) ||
      limparCPF(a.cpfLimpo || a.cpf).includes(limparCPF(termo))
    )
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  if (qtd) qtd.textContent = filtrados.length;
  if (filtrados.length === 0) {
    container.innerHTML = `<p style="color: #94a3b8; font-size: 13.5px;">Nenhum aluno encontrado.</p>`;
    return;
  }

  container.innerHTML = filtrados.map(a => {
    const cpfLimpo = limparCPF(a.cpfLimpo || a.cpf);
    return `
      <div class="list-item-row">
        <div>
          <strong>${escaparHTML(a.nome)}</strong>
          <small>CPF: ${escaparHTML(formatarCPF(cpfLimpo))} • Turma: ${escaparHTML(a.turma || "Sem turma")}</small>
        </div>
        <button type="button" onclick="excluirAluno('${escaparHTML(cpfLimpo)}')" style="background: rgba(220, 38, 38, 0.16); color: #fca5a5; border: 1px solid #ef4444; padding: 7px 12px; border-radius: 8px; font-size: 12.5px; font-weight: 600; cursor: pointer;">
          Excluir
        </button>
      </div>
    `;
  }).join("");
}

async function cadastrarAluno(event) {
  event.preventDefault();
  const nome = document.getElementById("nomeAluno").value.trim();
  const cpfLimpo = limparCPF(document.getElementById("cpfAluno").value);
  const turma = document.getElementById("turmaAluno").value.trim();

  if (!nome || !turma) return notificarSchoolControl("Preencha o nome e a turma do aluno.", "erro");
  if (!validarCPF(cpfLimpo)) return notificarSchoolControl("CPF inválido.", "erro");
  if (alunos.some(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo)) {
    return notificarSchoolControl("Já existe um aluno cadastrado com este CPF.", "erro");
  }

  const novoAluno = { id: (crypto?.randomUUID ? crypto.randomUUID() : cpfLimpo), nome, turma, cpf: formatarCPF(cpfLimpo), cpfLimpo };

  if (temFirestore()) {
    try {
      const { doc, setDoc, deleteDoc } = window.firebaseFirestore;
      await deleteDoc(doc(window.firebaseDB, COL_BLOQUEADOS_QR, cpfLimpo)).catch(() => {});
      await setDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo), {
        id: novoAluno.id, nome: novoAluno.nome, turma: novoAluno.turma, cpf: novoAluno.cpf, cpf_limpo: cpfLimpo
      }, { merge: true });
    } catch {
      return notificarSchoolControl("Falha ao salvar no Firestore.", "erro");
    }
  }

  alunos.push(novoAluno);
  alunosBloqueados = alunosBloqueados.filter(a => a.cpfLimpo !== cpfLimpo);
  salvarAlunosLocal();
  atualizarResumo();
  atualizarListaAlunos();
  event.target.reset();
  notificarSchoolControl(`Aluno ${nome} cadastrado com sucesso!`);
}

async function excluirAluno(cpfLimpoParam) {
  const cpfLimpo = limparCPF(cpfLimpoParam);
  const aluno = alunos.find(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo);
  if (!aluno) return;

  const confirmado = await confirmarAcaoSchoolControl({
    titulo: "Excluir aluno",
    mensagem: `Deseja realmente excluir ${aluno.nome} (${formatarCPF(cpfLimpo)})?`,
    textoConfirmar: "Confirmar exclusão"
  });
  if (!confirmado) return;

  const bloqueadoEm = new Date().toISOString();

  if (temFirestore()) {
    try {
      const { doc, setDoc, deleteDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_BLOQUEADOS_QR, cpfLimpo), {
        cpf_limpo: cpfLimpo,
        cpf: formatarCPF(cpfLimpo),
        nome: aluno.nome || "",
        turma: aluno.turma || "",
        bloqueado_em: bloqueadoEm
      });
      await deleteDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo));
    } catch {
      return notificarSchoolControl("Falha ao excluir no Firestore.", "erro");
    }
  }

  alunos = alunos.filter(a => limparCPF(a.cpfLimpo || a.cpf) !== cpfLimpo);
  alunosBloqueados = [
    ...alunosBloqueados.filter(a => a.cpfLimpo !== cpfLimpo),
    normalizarBloqueadoDoc({
      cpf_limpo: cpfLimpo,
      cpf: formatarCPF(cpfLimpo),
      nome: aluno.nome || "",
      turma: aluno.turma || "",
      bloqueado_em: bloqueadoEm
    }, cpfLimpo)
  ];
  salvarAlunosLocal();
  atualizarResumo();
  atualizarListaAlunos();
  notificarSchoolControl("Aluno excluído e movido para Excluídos!");
}

async function excluirTodosAlunos() {
  if (alunos.length === 0) return notificarSchoolControl("Não há alunos para excluir.", "erro");

  const confirmado = await confirmarAcaoSchoolControl({
    titulo: "Excluir todos os alunos",
    mensagem: `Isso vai apagar todos os ${alunos.length} alunos cadastrados. Deseja continuar?`,
    textoConfirmar: "Confirmar exclusão"
  });
  if (!confirmado) return;

  const bloqueadoEm = new Date().toISOString();

  if (temFirestore()) {
    try {
      const { doc, setDoc, deleteDoc } = window.firebaseFirestore;
      for (const a of alunos) {
        const cpfLimpo = limparCPF(a.cpfLimpo || a.cpf);
        if (cpfLimpo) {
          await setDoc(doc(window.firebaseDB, COL_BLOQUEADOS_QR, cpfLimpo), {
            cpf_limpo: cpfLimpo,
            cpf: formatarCPF(cpfLimpo),
            nome: a.nome || "",
            turma: a.turma || "",
            bloqueado_em: bloqueadoEm
          });
          await deleteDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo));
        }
      }
    } catch {
      return notificarSchoolControl("Falha ao excluir todos no Firestore.", "erro");
    }
  }

  const novosBloqueados = alunos.map(a => normalizarBloqueadoDoc({
    cpf_limpo: limparCPF(a.cpfLimpo || a.cpf),
    cpf: formatarCPF(a.cpfLimpo || a.cpf),
    nome: a.nome || "",
    turma: a.turma || "",
    bloqueado_em: bloqueadoEm
  }));
  alunosBloqueados = [
    ...alunosBloqueados.filter(b => !novosBloqueados.some(n => n.cpfLimpo === b.cpfLimpo)),
    ...novosBloqueados
  ];
  alunos = [];
  salvarAlunosLocal();
  atualizarResumo();
  atualizarListaAlunos();
  notificarSchoolControl("Todos os alunos foram excluídos e movidos para Excluídos!");
}

function mostrarTelaExcluidos() {
  telaAtualAdmin = "excluidos";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  const lista = [...alunosBloqueados].sort((a, b) =>
    (a.nome || "").localeCompare(b.nome || "", "pt-BR")
  );

  const linhasHtml = lista.length === 0
    ? `<p style="color: #94a3b8; font-size: 13.5px;">Nenhum aluno bloqueado no momento.</p>`
    : lista.map(item => {
      const dataStr = item.bloqueadoEm
        ? new Date(item.bloqueadoEm).toLocaleString("pt-BR")
        : "Data não registrada";
      return `
        <div class="list-item-row">
          <div>
            <strong>${escaparHTML(item.nome)}</strong>
            <small>CPF: ${escaparHTML(item.cpf)} • Turma: ${escaparHTML(item.turma)} • Excluído em: ${escaparHTML(dataStr)}</small>
          </div>
          <button type="button" onclick="liberarAlunoBloqueado('${escaparHTML(item.cpfLimpo)}')" style="background: rgba(16, 185, 129, 0.16); color: #6ee7b7; border: 1px solid #10b981; padding: 7px 14px; border-radius: 8px; font-size: 12.5px; font-weight: 700; cursor: pointer;">
            Liberar
          </button>
        </div>
      `;
    }).join("");

  area.innerHTML = `
    <div style="margin-bottom: 18px;">
      <h2 style="margin-bottom: 4px;">Alunos Excluídos / Bloqueados no QR</h2>
      <p style="font-size: 13.5px; color: #94a3b8;">Após atendimento na secretaria, clique em <strong>Liberar</strong> para permitir novo acesso via QR Code.</p>
    </div>
    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 10px;">
      ${linhasHtml}
    </div>
  `;
}

async function liberarAlunoBloqueado(cpfLimpoParam) {
  const cpfLimpo = limparCPF(cpfLimpoParam);
  if (!cpfLimpo) return;

  const bloqueado = alunosBloqueados.find(a => a.cpfLimpo === cpfLimpo);
  const confirmado = await confirmarAcaoSchoolControl({
    titulo: "Liberar aluno no QR Code",
    mensagem: `Deseja liberar ${bloqueado?.nome || formatarCPF(cpfLimpo)} para voltar a registrar pelo QR Code?`,
    textoConfirmar: "Liberar",
    textoCancelar: "Cancelar"
  });
  if (!confirmado) return;

  const hoje = dataDeHoje();

  if (temFirestore()) {
    try {
      const { doc, deleteDoc, collection, query, where, getDocs } = window.firebaseFirestore;
      const db = window.firebaseDB;

      await deleteDoc(doc(db, COL_BLOQUEADOS_QR, cpfLimpo));

      const qMovs = query(
        collection(db, COL_MOVIMENTACOES),
        where("cpf_limpo", "==", cpfLimpo),
        where("dia", "==", hoje)
      );
      const snapMovs = await getDocs(qMovs);
      for (const d of snapMovs.docs) {
        await deleteDoc(doc(db, COL_MOVIMENTACOES, d.id));
      }
    } catch (err) {
      console.error("Erro ao liberar aluno:", err);
      return notificarSchoolControl("Falha ao liberar aluno no Firestore.", "erro");
    }
  }

  localStorage.removeItem(`sc_ultimo_reg_${hoje}_${cpfLimpo}`);
  movimentacoes = movimentacoes.filter(
    m => !(m.dia === hoje && limparCPF(m.cpfLimpo || m.cpf) === cpfLimpo)
  );
  salvarMovimentacoesLocal();
  alunosBloqueados = alunosBloqueados.filter(a => a.cpfLimpo !== cpfLimpo);
  atualizarResumo();
  if (telaAtualAdmin === "excluidos") mostrarTelaExcluidos();
  notificarSchoolControl("Aluno liberado! O próximo QR será Entrada.");
}

function mostrarTelaMovimentacao() {
  telaAtualAdmin = "entrada";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  const opcoes = alunos
    .slice()
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(a => `<option value="${escaparHTML(limparCPF(a.cpfLimpo || a.cpf))}">${escaparHTML(a.nome)} — ${escaparHTML(a.turma)}</option>`)
    .join("");

  area.innerHTML = `
    <div style="margin-bottom: 18px;">
      <h2 style="margin-bottom: 4px;">Registrar Entrada / Saída Manual</h2>
      <p style="font-size: 13.5px; color: #94a3b8;">Selecione o aluno e o tipo de movimentação para gravar em tempo real.</p>
    </div>

    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 20px; max-width: 640px;">
      ${alunos.length === 0 ? `<p style="color: #94a3b8; font-size: 14px;">Cadastre pelo menos um aluno antes de registrar movimentações.</p>` : `
        <div style="margin-bottom: 16px;">
          <label style="display: block; font-size: 12.5px; color: #94a3b8; margin-bottom: 6px;">Selecione o aluno</label>
          <select id="selectAlunoMov" style="width: 100%; padding: 11px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #f8fafc;">${opcoes}</select>
        </div>
        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <button type="button" onclick="registrarMovimentacaoManual('Entrada')" style="flex: 1; background: #059669; color: #fff; border: 1px solid #10b981; padding: 12px 16px; border-radius: 9px; font-size: 14px; font-weight: 700; cursor: pointer;">Registrar Entrada</button>
          <button type="button" onclick="registrarMovimentacaoManual('Saída')" style="flex: 1; background: #d97706; color: #fff; border: 1px solid #f59e0b; padding: 12px 16px; border-radius: 9px; font-size: 14px; font-weight: 700; cursor: pointer;">Registrar Saída</button>
        </div>
      `}
    </div>
  `;
}

async function registrarMovimentacaoManual(tipo) {
  const select = document.getElementById("selectAlunoMov");
  const cpfLimpo = limparCPF(select?.value);
  const aluno = alunos.find(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo);
  if (!aluno) return notificarSchoolControl("Selecione um aluno válido.", "erro");

  const agora = new Date();
  const dia = dataDeHoje();
  const idDoc = `${dia}_${cpfLimpo}_${tipo}_${agora.getTime()}`;
  const novaMov = {
    id: idDoc, alunoId: aluno.id || cpfLimpo, cpf: formatarCPF(cpfLimpo), cpfLimpo,
    nome: aluno.nome, turma: aluno.turma, tipo, dataHora: agora.toISOString(), dia
  };

  if (temFirestore()) {
    try {
      const { doc, setDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, idDoc), {
        id: idDoc, aluno_id: novaMov.alunoId, cpf: novaMov.cpf, cpf_limpo: cpfLimpo,
        nome: novaMov.nome, turma: novaMov.turma, tipo: novaMov.tipo, data_hora: novaMov.dataHora, dia: novaMov.dia
      });
    } catch {
      return notificarSchoolControl("Falha ao registrar no Firestore.", "erro");
    }
  }

  movimentacoes.unshift(novaMov);
  salvarMovimentacoesLocal();
  atualizarResumo();
  atualizarTopbarInfo();
  notificarSchoolControl(`${tipo} de ${aluno.nome} registrada!`);
}

function mostrarHistorico() {
  telaAtualAdmin = "historico";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  const lista = [...movimentacoes].sort((a, b) => new Date(b.dataHora || b.data_hora) - new Date(a.dataHora || a.data_hora));
  const linhasHtml = lista.length === 0
    ? `<p style="color: #94a3b8; font-size: 13.5px;">Nenhuma movimentação registrada.</p>`
    : lista.map(m => {
      const isEntrada = m.tipo === "Entrada";
      const dataStr = new Date(m.dataHora || m.data_hora).toLocaleString("pt-BR");
      return `
        <div class="list-item-row">
          <div>
            <strong>${escaparHTML(m.nome)}</strong>
            <small>${escaparHTML(m.turma || "Sem turma")} • CPF: ${escaparHTML(m.cpf || "")} • ${escaparHTML(dataStr)}</small>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${isEntrada ? "rgba(16, 185, 129, 0.16)" : "rgba(245, 158, 11, 0.16)"}; color: ${isEntrada ? "#6ee7b7" : "#fcd34d"}; border: 1px solid ${isEntrada ? "#10b981" : "#f59e0b"};">${escaparHTML(m.tipo)}</span>
            <button type="button" onclick="excluirMovimentacao('${escaparHTML(m.id)}')" style="background: rgba(220, 38, 38, 0.16); color: #fca5a5; border: 1px solid #ef4444; padding: 6px 11px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;">Excluir</button>
          </div>
        </div>
      `;
    }).join("");

  area.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 18px;">
      <div>
        <h2 style="margin-bottom: 4px;">Histórico de Movimentações</h2>
        <p style="font-size: 13.5px; color: #94a3b8;">Total de ${lista.length} registros.</p>
      </div>
      <button type="button" onclick="excluirHistoricoInteiro()" style="background: rgba(220, 38, 38, 0.18); color: #fca5a5; border: 1px solid #ef4444; padding: 9px 14px; border-radius: 9px; font-size: 13px; font-weight: 700; cursor: pointer;">Excluir histórico inteiro</button>
    </div>
    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 10px;">${linhasHtml}</div>
  `;
}

async function excluirMovimentacao(idDoc) {
  const mov = movimentacoes.find(m => m.id === idDoc);
  if (!mov) return notificarSchoolControl("Movimentação não encontrada.", "erro");

  const confirmado = await confirmarAcaoSchoolControl({
    titulo: `Excluir ${mov.tipo.toLowerCase()}`,
    mensagem: `Deseja excluir o registro de ${mov.tipo} de ${mov.nome}?`,
    textoConfirmar: "Confirmar exclusão"
  });
  if (!confirmado) return;

  if (temFirestore()) {
    try {
      const { doc, deleteDoc } = window.firebaseFirestore;
      await deleteDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, idDoc));
    } catch {
      return notificarSchoolControl("Falha ao excluir no Firestore.", "erro");
    }
  }

  movimentacoes = movimentacoes.filter(m => m.id !== idDoc);
  salvarMovimentacoesLocal();
  atualizarResumo();
  atualizarTelaAtiva();
  notificarSchoolControl(`${mov.tipo} excluída com sucesso!`);
}

async function excluirHistoricoInteiro() {
  if (movimentacoes.length === 0) return notificarSchoolControl("Não há movimentações para excluir.", "erro");

  const c1 = await confirmarAcaoSchoolControl({
    titulo: "Excluir histórico inteiro",
    mensagem: `Isso vai apagar todas as ${movimentacoes.length} movimentações.`,
    textoConfirmar: "Confirmar exclusão"
  });
  if (!c1) return;

  const c2 = await confirmarAcaoSchoolControl({
    titulo: "Confirmação final de exclusão",
    mensagem: "Essa ação não pode ser desfeita. Confirma?",
    textoConfirmar: "Confirmar exclusão"
  });
  if (!c2) return;

  if (temFirestore()) {
    try {
      const { collection, getDocs, doc, deleteDoc } = window.firebaseFirestore;
      const snap = await getDocs(collection(window.firebaseDB, COL_MOVIMENTACOES));
      for (const d of snap.docs) await deleteDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, d.id));
    } catch {
      return notificarSchoolControl("Falha ao limpar o histórico no Firestore.", "erro");
    }
  }

  movimentacoes = [];
  salvarMovimentacoesLocal();
  atualizarResumo();
  atualizarTelaAtiva();
  notificarSchoolControl("Histórico inteiro excluído com sucesso!");
}

function exportarCsvCompleto() {
  if (movimentacoes.length === 0) return notificarSchoolControl("Não há movimentações para exportar.", "erro");

  const escaparCSV = valor => `"${String(valor ?? "").replace(/"/g, '""')}"`;
  const linhas = [
    ["Aluno", "CPF", "Turma", "Movimentação", "Data e horário"],
    ...movimentacoes.map(item => [
      item.nome, item.cpf || "", item.turma, item.tipo,
      new Date(item.dataHora || item.data_hora).toLocaleString("pt-BR")
    ])
  ];

  const csv = "\uFEFF" + linhas.map(l => l.map(escaparCSV).join(";")).join("\n");
  const arquivo = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = `schoolcontrol-completo-${dataDeHoje()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  notificarSchoolControl("CSV completo exportado com sucesso!");
}

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (subModalDashboardAberto) fecharSubModalDashboard();
  else if (dashboardOverlayAberto) fecharOverlayDashboard();
});

document.addEventListener("DOMContentLoaded", verificarSessaoAdmin);