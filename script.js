// ==========================================
// SCHOOLCONTROL - PAINEL ADMINISTRATIVO (FIRESTORE + FALLBACK LOCAL)
// ==========================================

const EMAIL_PADRAO = "samuel.silva75567@aluno.seduc.pa.gov.br";
const SENHA_PADRAO = "ScH@94mK#2026pL";
const CHAVE_QR_PADRAO = "SCHOOLCONTROL-A30DC0FB-F9E9-467A-886D-542D9B820F67";

const COL_ALUNOS = "sc_alunos";
const COL_MOVIMENTACOES = "sc_movimentacoes";
const COL_CONFIG = "sc_config";

let telaAtualAdmin = "inicio";
let telaAnteriorAdmin = "inicio";
let dashboardModalAberto = false;
let subModalDashboardAberto = false;

let alunos = [];
let movimentacoes = [];
let unsubAlunos = null;
let unsubMovimentacoes = null;
let firestoreConectado = false;

// Estado dos filtros do Dashboard
let filtroDashboardBusca = "";
let filtroDashboardTipo = "todos";
let filtroDashboardTurma = "todas";
let limiteFeedDashboard = 10;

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

function obterCredenciaisAdmin() {
  const salvo = JSON.parse(localStorage.getItem("schoolcontrol_admin_credenciais") || "null");
  if (salvo && salvo.email && salvo.senha) {
    return salvo;
  }
  return { email: EMAIL_PADRAO, senha: SENHA_PADRAO };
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

async function sincronizarCredenciaisFirestore() {
  if (!temFirestore()) return;
  const db = window.firebaseDB;
  const { doc, getDoc, setDoc } = window.firebaseFirestore;

  try {
    const ref = doc(db, COL_CONFIG, "admin");
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.email && snap.data()?.senha) {
      localStorage.setItem("schoolcontrol_admin_credenciais", JSON.stringify({
        email: snap.data().email,
        senha: snap.data().senha
      }));
    } else {
      const atual = obterCredenciaisAdmin();
      await setDoc(ref, atual, { merge: true });
    }
  } catch (erro) {
    console.warn("Aviso ao sincronizar credenciais no Firestore:", erro);
  }
}

function atualizarTelaAtiva() {
  if (dashboardModalAberto) {
    mostrarTelaDashboard();
    return;
  }
  if (telaAtualAdmin === "inicio") mostrarTelaInicio();
  else if (telaAtualAdmin === "alunos") atualizarListaAlunos();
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

  if (unsubAlunos) unsubAlunos();
  if (unsubMovimentacoes) unsubMovimentacoes();

  sincronizarCredenciaisFirestore();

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
// GARANTE MODAIS DE OVERLAY DO DASHBOARD NO DOM
// ==========================================

function garantirModaisDashboard() {
  if (!document.getElementById("scEstilosDashboardModal")) {
    const style = document.createElement("style");
    style.id = "scEstilosDashboardModal";
    style.textContent = `
      .modal-dashboard-overlay {
        position: fixed;
        inset: 0;
        background: rgba(4, 8, 18, 0.88);
        backdrop-filter: blur(4px);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 20px;
        z-index: 9600;
      }
      .modal-dashboard-card {
        background: #0f172a;
        border: 1px solid #334155;
        border-radius: 18px;
        padding: 28px 30px;
        width: 100%;
        max-width: 1180px;
        max-height: 92vh;
        overflow-y: auto;
        box-shadow: 0 28px 70px rgba(0, 0, 0, 0.78);
      }
      .modal-dashboard-topo {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding-bottom: 16px;
        margin-bottom: 22px;
        border-bottom: 1px solid #1e293b;
      }
      .modal-dashboard-topo span {
        color: #93c5fd;
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: 0.6px;
        text-transform: uppercase;
      }
      .btn-fechar-dashboard {
        background: #1e293b;
        color: #e2e8f0;
        border: 1px solid #334155;
        border-radius: 9px;
        padding: 8px 14px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.2s ease, color 0.2s ease;
      }
      .btn-fechar-dashboard:hover {
        background: #334155;
        color: #ffffff;
      }
    `;
    document.head.appendChild(style);
  }

  if (!document.getElementById("modalDashboardOverlay")) {
    const overlay = document.createElement("div");
    overlay.id = "modalDashboardOverlay";
    overlay.className = "modal-dashboard-overlay";
    overlay.onclick = event => {
      if (event.target === overlay) fecharModalDashboard();
    };
    overlay.innerHTML = `
      <div class="modal-dashboard-card">
        <div class="modal-dashboard-topo">
          <span>SchoolControl • Dashboard Operacional</span>
          <button type="button" class="btn-fechar-dashboard" onclick="fecharModalDashboard()">Fechar ✕</button>
        </div>
        <div id="conteudoModalDashboard"></div>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  if (!document.getElementById("modalAcaoDashboardOverlay")) {
    const subOverlay = document.createElement("div");
    subOverlay.id = "modalAcaoDashboardOverlay";
    subOverlay.className = "modal-dashboard-overlay";
    subOverlay.style.zIndex = "9700";
    subOverlay.onclick = event => {
      if (event.target === subOverlay) fecharSubModalDashboard();
    };
    subOverlay.innerHTML = `
      <div class="modal-dashboard-card" style="max-width: 720px;">
        <div class="modal-dashboard-topo">
          <span id="tituloSubModalDashboard">SchoolControl • Ação</span>
          <button type="button" class="btn-fechar-dashboard" onclick="fecharSubModalDashboard()">Voltar ao Dashboard ✕</button>
        </div>
        <div id="conteudoSubModalDashboard"></div>
      </div>
    `;
    document.body.appendChild(subOverlay);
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
          width: 36px;
          height: 36px;
          min-width: 36px;
          border-radius: 10px;
          background: rgba(239, 68, 68, 0.15);
          border: 1px solid rgba(239, 68, 68, 0.45);
          color: #fca5a5;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 16px;
          font-weight: bold;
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
        <button type="button" id="scBtnCancelarConfirmacao" style="background: #0f172a; border: 1px solid #334155; color: #cbd5e1; padding: 9px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer;">
          ${escaparHTML(textoCancelar)}
        </button>
        <button type="button" id="scBtnAceitarConfirmacao" style="background: #dc2626; border: 1px solid #ef4444; color: #ffffff; padding: 9px 18px; border-radius: 8px; font-size: 13px; font-weight: 700; cursor: pointer; box-shadow: 0 4px 14px rgba(220, 38, 38, 0.35);">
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
    position: fixed;
    bottom: 24px;
    right: 24px;
    width: 360px;
    max-width: calc(100vw - 32px);
    background: linear-gradient(145deg, #0b1324, #080d18);
    border: 1px solid #1e3a5f;
    border-left: 4px solid ${corBorda};
    border-radius: 12px;
    padding: 15px 18px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.6);
    color: #f8fafc;
    display: flex;
    align-items: center;
    gap: 12px;
    z-index: 99998;
    opacity: 0;
    transform: translateY(12px);
    transition: opacity 0.22s ease, transform 0.22s ease;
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

  if (firestoreConectado || temFirestore()) {
    badge.textContent = "● Firebase";
    badge.style.background = "rgba(16, 185, 129, 0.15)";
    badge.style.color = "#6ee7b7";
    badge.style.borderColor = "#10b981";
  } else {
    badge.textContent = "● Local";
    badge.style.background = "rgba(59, 130, 246, 0.15)";
    badge.style.color = "#93c5fd";
    badge.style.borderColor = "#3b82f6";
  }
}

function garantirBotoesRodapeAdmin() {
  const painel = document.getElementById("painelAdminPrincipal");
  if (!painel || document.getElementById("btnFlutuanteQrCode")) return;

  const btnQr = document.createElement("button");
  btnQr.id = "btnFlutuanteQrCode";
  btnQr.type = "button";
  btnQr.textContent = "Abrir tela do QR ↗";
  btnQr.onclick = abrirPaginaQrCode;
  btnQr.style.cssText = `
    position: fixed;
    bottom: 18px;
    left: 205px;
    background: #0f172a;
    color: #6ee7b7;
    border: 1px solid #10b981;
    padding: 10px 16px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
    z-index: 900;
    transition: 0.2s;
  `;
  btnQr.onmouseenter = () => {
    btnQr.style.background = "#064e3b";
    btnQr.style.color = "#ffffff";
  };
  btnQr.onmouseleave = () => {
    btnQr.style.background = "#0f172a";
    btnQr.style.color = "#6ee7b7";
  };

  painel.appendChild(btnQr);
}

function verificarSessaoAdmin() {
  const logado = sessionStorage.getItem("schoolcontrol_admin_logado") === "true";
  const telaLogin = document.getElementById("telaLoginAdmin");
  const painel = document.getElementById("painelAdminPrincipal");

  if (!telaLogin || !painel) return;

  if (logado) {
    telaLogin.style.display = "none";
    painel.style.display = "block";
    garantirModaisDashboard();
    garantirBotoesRodapeAdmin();
    iniciarEscutaFirestore();
    atualizarIndicadorNuvem();
    atualizarResumo();
    abrirTela("inicio");
  } else {
    telaLogin.style.display = "flex";
    painel.style.display = "none";
  }
}

document.getElementById("formLoginAdmin")?.addEventListener("submit", function (event) {
  event.preventDefault();

  const emailDigitado = document.getElementById("emailAdmin").value.trim().toLowerCase();
  const senhaDigitada = document.getElementById("senhaAdmin").value;
  const erroBox = document.getElementById("erroLoginAdmin");
  const credenciais = obterCredenciaisAdmin();

  if (emailDigitado === credenciais.email.toLowerCase() && senhaDigitada === credenciais.senha) {
    erroBox.style.display = "none";
    sessionStorage.setItem("schoolcontrol_admin_logado", "true");
    verificarSessaoAdmin();
  } else {
    erroBox.style.display = "block";
  }
});

function sairDoPainel() {
  sessionStorage.removeItem("schoolcontrol_admin_logado");
  document.getElementById("senhaAdmin").value = "";
  verificarSessaoAdmin();
}

function abrirPaginaQrCode() {
  window.open(`${obterBaseUrlPainel()}/qrcode.html`, "_blank");
}

// ==========================================
// MODAL: MUDAR SENHA DE ADMIN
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
  subtitulo.textContent = "Confirme sua senha antiga para liberar a alteração.";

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

document.getElementById("formVerificarSenhaAntiga")?.addEventListener("submit", function (event) {
  event.preventDefault();

  const senhaDigitada = document.getElementById("senhaAntigaInput").value;
  const erroModal = document.getElementById("erroModalSenha");
  const credenciais = obterCredenciaisAdmin();

  if (senhaDigitada !== credenciais.senha) {
    erroModal.textContent = "Senha antiga incorreta. Tente novamente.";
    erroModal.style.display = "block";
    return;
  }

  erroModal.style.display = "none";
  document.getElementById("subtituloModalSenha").textContent = "Senha verificada! Preencha os novos dados abaixo.";
  document.getElementById("novoEmailModal").value = credenciais.email;

  document.getElementById("formVerificarSenhaAntiga").style.display = "none";
  document.getElementById("formDefinirNovaSenha").style.display = "block";
  document.getElementById("novaSenhaModal").focus();
});

document.getElementById("formDefinirNovaSenha")?.addEventListener("submit", async function (event) {
  event.preventDefault();

  const novoEmail = document.getElementById("novoEmailModal").value.trim();
  const novaSenha = document.getElementById("novaSenhaModal").value;
  const confirmarSenha = document.getElementById("confirmarNovaSenhaModal").value;
  const erroModal = document.getElementById("erroModalSenha");

  if (!novoEmail || !novaSenha) {
    erroModal.textContent = "Preencha o e-mail e a nova senha.";
    erroModal.style.display = "block";
    return;
  }

  if (novaSenha !== confirmarSenha) {
    erroModal.textContent = "A nova senha e a confirmação não coincidem.";
    erroModal.style.display = "block";
    return;
  }

  const novasCredenciais = { email: novoEmail, senha: novaSenha };
  localStorage.setItem("schoolcontrol_admin_credenciais", JSON.stringify(novasCredenciais));

  if (temFirestore()) {
    try {
      const { doc, setDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_CONFIG, "admin"), novasCredenciais, { merge: true });
    } catch (erro) {
      console.warn("Erro ao salvar nova senha no Firestore:", erro);
    }
  }

  fecharModalMudarSenha();
  notificarSchoolControl("Senha de administrador alterada com sucesso!");
});

// ==========================================
// CONTADORES, ESTADO DA BARRA E NAVEGAÇÃO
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
  const btnDash = document.getElementById("btnAbrirDashboardTopo");
  if (btnDash) {
    btnDash.classList.toggle("ativo", tela === "dashboard");
  }

  document.querySelectorAll(".admin-nav button").forEach(btn => {
    const onclickAttr = btn.getAttribute("onclick") || "";
    btn.classList.toggle("ativo", onclickAttr.includes(`'${tela}'`));
  });
}

function controlarVisibilidadeResumo(tela) {
  const resumo = document.querySelector(".resumo");
  if (!resumo) return;
  resumo.style.display = tela === "historico" ? "" : "none";
}

function fecharSubModalDashboard() {
  const modal = document.getElementById("modalAcaoDashboardOverlay");
  if (modal) modal.style.display = "none";
  subModalDashboardAberto = false;
  if (dashboardModalAberto) {
    mostrarTelaDashboard();
  }
}

function fecharModalDashboard() {
  fecharSubModalDashboard();
  const modal = document.getElementById("modalDashboardOverlay");
  if (modal) modal.style.display = "none";
  dashboardModalAberto = false;
  telaAtualAdmin = telaAnteriorAdmin || "inicio";
  atualizarBotoesAtivos(telaAtualAdmin);
  controlarVisibilidadeResumo(telaAtualAdmin);
}

function abrirTela(tela) {
  garantirModaisDashboard();

  if (tela === "dashboard") {
    if (telaAtualAdmin !== "dashboard") {
      telaAnteriorAdmin = telaAtualAdmin;
    }
    telaAtualAdmin = "dashboard";
    dashboardModalAberto = true;
    atualizarBotoesAtivos("dashboard");
    const modal = document.getElementById("modalDashboardOverlay");
    if (modal) modal.style.display = "flex";
    mostrarTelaDashboard();
    return;
  }

  if (dashboardModalAberto) {
    const modal = document.getElementById("modalDashboardOverlay");
    if (modal) modal.style.display = "none";
    dashboardModalAberto = false;
  }

  telaAtualAdmin = tela;
  telaAnteriorAdmin = tela;
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  atualizarBotoesAtivos(tela);
  controlarVisibilidadeResumo(tela);

  if (tela === "inicio") mostrarTelaInicio();
  else if (tela === "alunos") mostrarTelaAlunos();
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
  let entradasHoje = 0;
  let saidasHoje = 0;

  ordenadas.forEach(m => {
    const chave = limparCPF(m.cpfLimpo || m.cpf_limpo || m.cpf) || m.alunoId || m.aluno_id || m.nome;
    const dataObj = new Date(m.dataHora || m.data_hora);
    const horaCheia = `${String(dataObj.getHours()).padStart(2, "0")}:00`;
    contagemHoras[horaCheia] = (contagemHoras[horaCheia] || 0) + 1;

    if (m.tipo === "Entrada") {
      entradasHoje++;
      estadoPorAluno[chave] = {
        presente: true,
        saiu: false,
        nome: m.nome,
        turma: m.turma || "Sem turma",
        cpf: m.cpf || "",
        ultimaHora: dataObj
      };
    } else if (m.tipo === "Saída") {
      saidasHoje++;
      estadoPorAluno[chave] = {
        presente: false,
        saiu: true,
        nome: m.nome,
        turma: m.turma || "Sem turma",
        cpf: m.cpf || "",
        ultimaHora: dataObj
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

  return {
    hoje,
    hojeBR,
    movsHoje,
    presentesAgora,
    listaPresentes,
    jaSairamHoje,
    semRegistroHoje,
    entradasHoje,
    saidasHoje,
    totalCadastrados,
    picoHorario,
    picoQtd,
    porTurma
  };
}

// ==========================================
// TELA INÍCIO (LIMPA)
// ==========================================

function mostrarTelaInicio() {
  telaAtualAdmin = "inicio";
  const area = document.getElementById("areaConteudo");
  if (!area) return;
  area.innerHTML = "";
}

// ==========================================
// DASHBOARD OPERACIONAL EM OVERLAY (ESPAÇADO)
// ==========================================

function atualizarFiltrosDashboard(campo, valor) {
  if (campo === "busca") filtroDashboardBusca = valor;
  if (campo === "tipo") filtroDashboardTipo = valor;
  if (campo === "turma") filtroDashboardTurma = valor;
  if (campo === "limite") limiteFeedDashboard = Number(valor) || 10;
  renderizarConteudoFeedDashboard();
}

function renderizarConteudoFeedDashboard() {
  const container = document.getElementById("dashboardFeedContainer");
  const contador = document.getElementById("dashboardFeedContador");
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
    .sort((a, b) => new Date(b.dataHora || b.data_hora) - new Date(a.dataHora || a.data_hora));

  if (contador) {
    contador.textContent = `Exibindo ${Math.min(filtrados.length, limiteFeedDashboard)} de ${filtrados.length} registro(s)`;
  }

  const fatiados = filtrados.slice(0, limiteFeedDashboard);

  if (fatiados.length === 0) {
    container.innerHTML = `<p style="color: #94a3b8; font-size: 13.5px; padding: 14px 0;">Nenhuma movimentação encontrada para os filtros aplicados.</p>`;
    return;
  }

  container.innerHTML = fatiados.map(m => {
    const isEntrada = m.tipo === "Entrada";
    const dataObj = new Date(m.dataHora || m.data_hora);
    const hora = dataObj.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    const dataCurta = dataObj.toLocaleDateString("pt-BR");

    return `
      <div style="
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 12px;
        padding: 14px 16px;
        border-radius: 11px;
        background: #080f1d;
        border: 1px solid #1e2f48;
      ">
        <div>
          <strong style="color: #f8fafc; font-size: 14.5px; display: block; margin-bottom: 3px;">${escaparHTML(m.nome)}</strong>
          <span style="color: #94a3b8; font-size: 12.5px;">
            ${escaparHTML(m.turma || "Sem turma")} • CPF: ${escaparHTML(m.cpf || "—")} • ${escaparHTML(dataCurta)} às ${escaparHTML(hora)}
          </span>
        </div>
        <span style="
          padding: 5px 12px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 700;
          background: ${isEntrada ? "rgba(16, 185, 129, 0.16)" : "rgba(245, 158, 11, 0.16)"};
          color: ${isEntrada ? "#6ee7b7" : "#fcd34d"};
          border: 1px solid ${isEntrada ? "#10b981" : "#f59e0b"};
        ">${escaparHTML(m.tipo)}</span>
      </div>
    `;
  }).join("");
}

function mostrarTelaDashboard() {
  const area = document.getElementById("conteudoModalDashboard");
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
    ? `<p style="color: #94a3b8; font-size: 13.5px;">Cadastre alunos para acompanhar a ocupação por turma.</p>`
    : turmasNomes.map(turma => {
      const info = dados.porTurma[turma];
      const pct = info.total > 0 ? Math.round((info.presentes / info.total) * 100) : 0;
      return `
        <div style="background: #080f1d; border: 1px solid #1e2f48; border-radius: 11px; padding: 14px 16px; margin-bottom: 12px;">
          <div style="display: flex; justify-content: space-between; align-items: center; font-size: 14px; color: #f8fafc; margin-bottom: 8px;">
            <strong>${escaparHTML(turma)}</strong>
            <span style="font-size: 12px; color: #93c5fd; font-weight: 700;">${pct}% presentes</span>
          </div>
          <div style="width: 100%; height: 9px; background: #0f172a; border-radius: 999px; overflow: hidden; margin-bottom: 10px;">
            <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #2563eb, #38bdf8); border-radius: 999px;"></div>
          </div>
          <div style="display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: #94a3b8;">
            <span><strong style="color: #6ee7b7;">${info.presentes}</strong> presentes</span>
            <span><strong style="color: #fcd34d;">${info.sairam}</strong> saíram</span>
            <span><strong style="color: #cbd5e1;">${info.ausentes}</strong> sem registro</span>
            <span>total: <strong>${info.total}</strong></span>
          </div>
        </div>
      `;
    }).join("");

  const presentesHtml = dados.listaPresentes.length === 0
    ? `<p style="color: #94a3b8; font-size: 13.5px; padding: 8px 0;">Nenhum aluno presente na escola no momento.</p>`
    : dados.listaPresentes.map(p => {
      const horaEntrada = p.ultimaHora.toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit"
      });
      return `
        <div style="
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 12px 14px;
          border-radius: 10px;
          background: #080f1d;
          border: 1px solid #1e2f48;
        ">
          <div>
            <strong style="color: #f8fafc; font-size: 14px; display: block; margin-bottom: 2px;">${escaparHTML(p.nome)}</strong>
            <span style="color: #94a3b8; font-size: 12px;">${escaparHTML(p.turma)} • Entrada às ${escaparHTML(horaEntrada)}</span>
          </div>
          <span style="font-size: 11px; font-weight: 700; color: #6ee7b7; background: rgba(16, 185, 129, 0.14); border: 1px solid #10b981; padding: 4px 9px; border-radius: 999px;">NA ESCOLA</span>
        </div>
      `;
    }).join("");

  area.innerHTML = `
    <!-- ZONA 1: CABEÇALHO LIMPO -->
    <div style="margin-bottom: 20px;">
      <h2 style="margin: 0 0 6px; font-size: 26px; color: #f8fafc;">Visão Geral da Escola</h2>
      <p style="font-size: 13.5px; color: #94a3b8; margin: 0;">
        Data: <strong style="color: #e2e8f0;">${escaparHTML(dados.hojeBR)}</strong>
        • Horário de pico: <strong style="color: #e2e8f0;">${escaparHTML(dados.picoHorario)}</strong>${dados.picoQtd > 0 ? ` (${dados.picoQtd} reg.)` : ""}
        • ${dados.movsHoje.length} hoje / ${movimentacoes.length} no total
      </p>
    </div>

    <!-- ZONA 2: AÇÕES RÁPIDAS (SEPARADAS DO TÍTULO) -->
    <div style="
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      padding: 14px 16px;
      margin-bottom: 26px;
      background: #0b1324;
      border: 1px solid #1e293b;
      border-radius: 12px;
    ">
      <button
        type="button"
        onclick="abrirSubModalCadastroDashboard()"
        style="background: #2563eb; color: #fff; border: none; padding: 11px 16px; border-radius: 9px; font-size: 13px; font-weight: 700; cursor: pointer;"
      >
        + Cadastrar aluno
      </button>
      <button
        type="button"
        onclick="abrirSubModalMovimentacaoDashboard()"
        style="background: #0f172a; color: #e2e8f0; border: 1px solid #29415f; padding: 11px 16px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;"
      >
        Entrada / Saída manual
      </button>
      <button
        type="button"
        onclick="exportarCsvHojeAdmin()"
        style="background: #0f172a; color: #93c5fd; border: 1px solid #3b82f6; padding: 11px 16px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;"
      >
        Baixar CSV hoje (${dados.movsHoje.length})
      </button>
      <button
        type="button"
        onclick="exportarCsvCompleto()"
        style="background: #0f172a; color: #cbd5e1; border: 1px solid #334155; padding: 11px 16px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;"
      >
        Baixar CSV completo (${movimentacoes.length})
      </button>
    </div>

    <!-- ZONA 3: KPIs EM GRADE FOLGADA -->
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(195px, 1fr)); gap: 18px; margin-bottom: 28px;">
      <div style="background: linear-gradient(145deg, #0b1729, #132847); border: 1px solid #3b82f6; border-radius: 14px; padding: 20px;">
        <span style="font-size: 12.5px; color: #93c5fd; font-weight: 600;">Presentes agora</span>
        <div style="font-size: 32px; font-weight: 700; color: #ffffff; margin: 10px 0 4px;">${dados.presentesAgora}</div>
        <span style="font-size: 12px; color: #94a3b8;">${taxaPresenca}% da base total</span>
      </div>

      <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 20px;">
        <span style="font-size: 12.5px; color: #94a3b8; font-weight: 600;">Entradas hoje</span>
        <div style="font-size: 32px; font-weight: 700; color: #6ee7b7; margin: 10px 0 4px;">${dados.entradasHoje}</div>
        <span style="font-size: 12px; color: #94a3b8;">${taxaEntrada}% da base cadastrada</span>
      </div>

      <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 20px;">
        <span style="font-size: 12.5px; color: #94a3b8; font-weight: 600;">Saídas hoje</span>
        <div style="font-size: 32px; font-weight: 700; color: #fcd34d; margin: 10px 0 4px;">${dados.saidasHoje}</div>
        <span style="font-size: 12px; color: #94a3b8;">${taxaSaida}% das entradas de hoje</span>
      </div>

      <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 20px;">
        <span style="font-size: 12.5px; color: #94a3b8; font-weight: 600;">Sem registro hoje</span>
        <div style="font-size: 32px; font-weight: 700; color: #e2e8f0; margin: 10px 0 4px;">${dados.semRegistroHoje}</div>
        <span style="font-size: 12px; color: #94a3b8;">Ausentes ou ainda não chegaram</span>
      </div>

      <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 20px;">
        <span style="font-size: 12.5px; color: #94a3b8; font-weight: 600;">Alunos cadastrados</span>
        <div style="font-size: 32px; font-weight: 700; color: #60a5fa; margin: 10px 0 4px;">${dados.totalCadastrados}</div>
        <span style="font-size: 12px; color: #94a3b8;">Total na base ativa</span>
      </div>
    </div>

    <!-- ZONA 4A: TURMAS + PRESENTES AGORA -->
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 24px; margin-bottom: 28px;">
      <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 22px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <h3 style="margin: 0; font-size: 16.5px; color: #f8fafc;">Presença detalhada por turma</h3>
          <span style="font-size: 12px; color: #94a3b8;">${turmasNomes.length} turma(s)</span>
        </div>
        <div>
          ${turmasHtml}
        </div>
      </div>

      <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 22px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
          <h3 style="margin: 0; font-size: 16.5px; color: #f8fafc;">Presentes na escola agora</h3>
          <span style="font-size: 11px; font-weight: 700; color: #6ee7b7; background: rgba(16, 185, 129, 0.14); padding: 4px 10px; border-radius: 999px;">${dados.presentesAgora} ATIVO(S)</span>
        </div>
        <div style="display: flex; flex-direction: column; gap: 10px; max-height: 300px; overflow-y: auto; padding-right: 4px;">
          ${presentesHtml}
        </div>
      </div>
    </div>

    <!-- ZONA 4B: FEED DETALHADO COM FILTROS -->
    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 14px; padding: 22px;">
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
        <div>
          <h3 style="margin: 0 0 3px; font-size: 16.5px; color: #f8fafc;">Feed de Movimentações</h3>
          <span id="dashboardFeedContador" style="font-size: 12.5px; color: #94a3b8;"></span>
        </div>
        <span style="font-size: 11px; font-weight: 700; color: #6ee7b7; background: rgba(16, 185, 129, 0.14); padding: 4px 10px; border-radius: 999px;">AO VIVO</span>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 18px;">
        <input
          type="text"
          value="${escaparHTML(filtroDashboardBusca)}"
          oninput="atualizarFiltrosDashboard('busca', this.value)"
          placeholder="Buscar aluno, CPF ou turma..."
          style="padding: 10px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 13px;"
        >
        <select
          onchange="atualizarFiltrosDashboard('tipo', this.value)"
          style="padding: 10px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 13px;"
        >
          <option value="todos" ${filtroDashboardTipo === "todos" ? "selected" : ""}>Todos os tipos</option>
          <option value="Entrada" ${filtroDashboardTipo === "Entrada" ? "selected" : ""}>Apenas Entradas</option>
          <option value="Saída" ${filtroDashboardTipo === "Saída" ? "selected" : ""}>Apenas Saídas</option>
        </select>
        <select
          onchange="atualizarFiltrosDashboard('turma', this.value)"
          style="padding: 10px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 13px;"
        >
          <option value="todas" ${filtroDashboardTurma === "todas" ? "selected" : ""}>Todas as turmas</option>
          ${opcoesTurma}
        </select>
        <select
          onchange="atualizarFiltrosDashboard('limite', this.value)"
          style="padding: 10px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 13px;"
        >
          <option value="5" ${limiteFeedDashboard === 5 ? "selected" : ""}>Mostrar 5</option>
          <option value="10" ${limiteFeedDashboard === 10 ? "selected" : ""}>Mostrar 10</option>
          <option value="20" ${limiteFeedDashboard === 20 ? "selected" : ""}>Mostrar 20</option>
          <option value="50" ${limiteFeedDashboard === 50 ? "selected" : ""}>Mostrar 50</option>
        </select>
      </div>

      <div id="dashboardFeedContainer" style="display: flex; flex-direction: column; gap: 10px;"></div>
    </div>
  `;

  renderizarConteudoFeedDashboard();
}

// ==========================================
// SUB-OVERLAYS DO DASHBOARD (CADASTRO / MOVIMENTAÇÃO)
// ==========================================

function abrirSubModalCadastroDashboard() {
  garantirModaisDashboard();
  const modal = document.getElementById("modalAcaoDashboardOverlay");
  const titulo = document.getElementById("tituloSubModalDashboard");
  const corpo = document.getElementById("conteudoSubModalDashboard");
  if (!modal || !corpo) return;

  if (titulo) titulo.textContent = "SchoolControl • Cadastrar aluno";
  subModalDashboardAberto = true;
  modal.style.display = "flex";

  corpo.innerHTML = `
    <form id="formCadastroAlunoDashboard" style="display: flex; flex-direction: column; gap: 16px;">
      <div>
        <label style="display: block; font-size: 12.5px; color: #cbd5e1; margin-bottom: 6px; font-weight: 600;">Nome completo</label>
        <input id="dashNomeAluno" type="text" required placeholder="Ex: João Silva" style="width: 100%; padding: 12px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 14px;">
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
        <div>
          <label style="display: block; font-size: 12.5px; color: #cbd5e1; margin-bottom: 6px; font-weight: 600;">CPF</label>
          <input id="dashCpfAluno" type="text" required maxlength="14" placeholder="000.000.000-00" style="width: 100%; padding: 12px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 14px;">
        </div>
        <div>
          <label style="display: block; font-size: 12.5px; color: #cbd5e1; margin-bottom: 6px; font-weight: 600;">Turma</label>
          <input id="dashTurmaAluno" type="text" required placeholder="Ex: 3º Ano A" style="width: 100%; padding: 12px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 14px;">
        </div>
      </div>
      <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
        <button type="button" onclick="fecharSubModalDashboard()" style="background: #1e293b; color: #cbd5e1; border: 1px solid #334155; padding: 10px 16px; border-radius: 9px; font-weight: 600; cursor: pointer;">Cancelar</button>
        <button type="submit" style="background: #2563eb; color: #fff; border: none; padding: 10px 18px; border-radius: 9px; font-weight: 700; cursor: pointer;">+ Salvar aluno</button>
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

    if (!nome || !turma) return notificarSchoolControl("Preencha o nome e a turma do aluno.", "erro");
    if (!validarCPF(cpfLimpo)) return notificarSchoolControl("CPF inválido. Verifique os dígitos informados.", "erro");
    if (alunos.some(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo)) {
      return notificarSchoolControl("Já existe um aluno cadastrado com este CPF.", "erro");
    }

    const novoAluno = {
      id: (crypto?.randomUUID ? crypto.randomUUID() : cpfLimpo),
      nome,
      turma,
      cpf: formatarCPF(cpfLimpo),
      cpfLimpo
    };

    if (temFirestore()) {
      try {
        const { doc, setDoc } = window.firebaseFirestore;
        await setDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo), {
          id: novoAluno.id,
          nome: novoAluno.nome,
          turma: novoAluno.turma,
          cpf: novoAluno.cpf,
          cpf_limpo: cpfLimpo
        }, { merge: true });
      } catch (erro) {
        console.error("Erro ao salvar aluno no Firestore:", erro);
        return notificarSchoolControl("Falha ao salvar no Firestore.", "erro");
      }
    }

    alunos.push(novoAluno);
    salvarAlunosLocal();
    atualizarResumo();
    notificarSchoolControl(`Aluno ${nome} cadastrado com sucesso!`);
    fecharSubModalDashboard();
  });
}

function abrirSubModalMovimentacaoDashboard() {
  garantirModaisDashboard();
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
    .map(a => `<option value="${escaparHTML(limparCPF(a.cpfLimpo || a.cpf))}">${escaparHTML(a.nome)} — ${escaparHTML(a.turma)} (${escaparHTML(formatarCPF(a.cpfLimpo || a.cpf))})</option>`)
    .join("");

  corpo.innerHTML = alunos.length === 0
    ? `<p style="color: #94a3b8; font-size: 14px;">Cadastre pelo menos um aluno antes de registrar movimentações.</p>`
    : `
      <div style="display: flex; flex-direction: column; gap: 18px;">
        <div>
          <label style="display: block; font-size: 12.5px; color: #cbd5e1; margin-bottom: 6px; font-weight: 600;">Selecione o aluno</label>
          <select id="dashSelectAlunoMov" style="width: 100%; padding: 12px 13px; border-radius: 9px; border: 1px solid #334155; background: #080f1d; color: #f8fafc; font-size: 14px;">
            ${opcoes}
          </select>
        </div>
        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <button type="button" onclick="registrarMovDashboard('Entrada')" style="flex: 1; background: #059669; color: #fff; border: 1px solid #10b981; padding: 12px 16px; border-radius: 9px; font-size: 14px; font-weight: 700; cursor: pointer;">Registrar Entrada</button>
          <button type="button" onclick="registrarMovDashboard('Saída')" style="flex: 1; background: #d97706; color: #fff; border: 1px solid #f59e0b; padding: 12px 16px; border-radius: 9px; font-size: 14px; font-weight: 700; cursor: pointer;">Registrar Saída</button>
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
    id: idDoc,
    alunoId: aluno.id || cpfLimpo,
    cpf: formatarCPF(cpfLimpo),
    cpfLimpo,
    nome: aluno.nome,
    turma: aluno.turma,
    tipo,
    dataHora: agora.toISOString(),
    dia
  };

  if (temFirestore()) {
    try {
      const { doc, setDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, idDoc), {
        id: idDoc,
        aluno_id: novaMov.alunoId,
        cpf: novaMov.cpf,
        cpf_limpo: cpfLimpo,
        nome: novaMov.nome,
        turma: novaMov.turma,
        tipo: novaMov.tipo,
        data_hora: novaMov.dataHora,
        dia: novaMov.dia
      });
    } catch (erro) {
      console.error("Erro ao registrar movimentação no Firestore:", erro);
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
      item.nome,
      item.cpf || "",
      item.turma,
      item.tipo,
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
// TELA DE ALUNOS
// ==========================================

function mostrarTelaAlunos() {
  telaAtualAdmin = "alunos";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  area.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 18px;">
      <div>
        <h2 style="margin-bottom: 4px;">Gerenciar Alunos</h2>
        <p style="font-size: 13.5px; color: #94a3b8;">Cadastre, pesquise ou remova alunos sincronizados com o Firestore.</p>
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
        <button type="submit" style="background: #2563eb; color: #fff; border: none; padding: 10px 18px; border-radius: 9px; font-size: 13.5px; font-weight: 700; cursor: pointer;">
          + Salvar aluno
        </button>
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

  document.getElementById("cpfAluno")?.addEventListener("input", e => {
    e.target.value = formatarCPF(e.target.value);
  });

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
      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; padding: 12px 14px; border-radius: 10px; background: #080f1d; border: 1px solid #1e2f48;">
        <div>
          <strong style="color: #f8fafc; font-size: 14.5px; display: block;">${escaparHTML(a.nome)}</strong>
          <span style="color: #94a3b8; font-size: 12.5px;">CPF: ${escaparHTML(formatarCPF(cpfLimpo))} • Turma: ${escaparHTML(a.turma || "Sem turma")}</span>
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
  const cpfRaw = document.getElementById("cpfAluno").value;
  const turma = document.getElementById("turmaAluno").value.trim();
  const cpfLimpo = limparCPF(cpfRaw);

  if (!nome || !turma) {
    notificarSchoolControl("Preencha o nome e a turma do aluno.", "erro");
    return;
  }

  if (!validarCPF(cpfLimpo)) {
    notificarSchoolControl("CPF inválido. Verifique os dígitos informados.", "erro");
    return;
  }

  if (alunos.some(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo)) {
    notificarSchoolControl("Já existe um aluno cadastrado com este CPF.", "erro");
    return;
  }

  const novoAluno = {
    id: (crypto?.randomUUID ? crypto.randomUUID() : cpfLimpo),
    nome,
    turma,
    cpf: formatarCPF(cpfLimpo),
    cpfLimpo
  };

  if (temFirestore()) {
    try {
      const { doc, setDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo), {
        id: novoAluno.id,
        nome: novoAluno.nome,
        turma: novoAluno.turma,
        cpf: novoAluno.cpf,
        cpf_limpo: cpfLimpo
      }, { merge: true });
    } catch (erro) {
      console.error("Erro ao salvar aluno no Firestore:", erro);
      notificarSchoolControl("Falha ao salvar no Firestore.", "erro");
      return;
    }
  }

  alunos.push(novoAluno);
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

  if (temFirestore()) {
    try {
      const { doc, deleteDoc } = window.firebaseFirestore;
      await deleteDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo));
    } catch (erro) {
      console.error("Erro ao excluir aluno no Firestore:", erro);
      notificarSchoolControl("Falha ao excluir no Firestore.", "erro");
      return;
    }
  }

  alunos = alunos.filter(a => limparCPF(a.cpfLimpo || a.cpf) !== cpfLimpo);
  salvarAlunosLocal();
  atualizarResumo();
  atualizarListaAlunos();
  notificarSchoolControl("Aluno excluído com sucesso!");
}

async function excluirTodosAlunos() {
  if (alunos.length === 0) {
    notificarSchoolControl("Não há alunos para excluir.", "erro");
    return;
  }

  const confirmado = await confirmarAcaoSchoolControl({
    titulo: "Excluir todos os alunos",
    mensagem: `Isso vai apagar todos os ${alunos.length} alunos cadastrados. Deseja continuar?`,
    textoConfirmar: "Confirmar exclusão"
  });
  if (!confirmado) return;

  if (temFirestore()) {
    try {
      const { doc, deleteDoc } = window.firebaseFirestore;
      for (const a of alunos) {
        const cpfLimpo = limparCPF(a.cpfLimpo || a.cpf);
        if (cpfLimpo) {
          await deleteDoc(doc(window.firebaseDB, COL_ALUNOS, cpfLimpo));
        }
      }
    } catch (erro) {
      console.error("Erro ao excluir todos os alunos no Firestore:", erro);
      notificarSchoolControl("Falha ao excluir todos no Firestore.", "erro");
      return;
    }
  }

  alunos = [];
  salvarAlunosLocal();
  atualizarResumo();
  atualizarListaAlunos();
  notificarSchoolControl("Todos os alunos foram excluídos!");
}

// ==========================================
// TELA DE ENTRADA / SAÍDA MANUAL
// ==========================================

function mostrarTelaMovimentacao() {
  telaAtualAdmin = "entrada";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  const opcoes = alunos
    .slice()
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
    .map(a => `<option value="${escaparHTML(limparCPF(a.cpfLimpo || a.cpf))}">${escaparHTML(a.nome)} — ${escaparHTML(a.turma)} (${escaparHTML(formatarCPF(a.cpfLimpo || a.cpf))})</option>`)
    .join("");

  area.innerHTML = `
    <div style="margin-bottom: 18px;">
      <h2 style="margin-bottom: 4px;">Registrar Entrada / Saída Manual</h2>
      <p style="font-size: 13.5px; color: #94a3b8;">Selecione o aluno e o tipo de movimentação para gravar em tempo real.</p>
    </div>

    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 20px; max-width: 640px;">
      ${alunos.length === 0 ? `
        <p style="color: #94a3b8; font-size: 14px;">Cadastre pelo menos um aluno antes de registrar movimentações.</p>
      ` : `
        <div style="margin-bottom: 16px;">
          <label style="display: block; font-size: 12.5px; color: #94a3b8; margin-bottom: 6px;">Selecione o aluno</label>
          <select id="selectAlunoMov" style="width: 100%; padding: 11px 12px; border-radius: 8px; border: 1px solid #334155; background: #080f1d; color: #f8fafc;">
            ${opcoes}
          </select>
        </div>
        <div style="display: flex; gap: 12px; flex-wrap: wrap;">
          <button type="button" onclick="registrarMovimentacaoManual('Entrada')" style="flex: 1; background: #059669; color: #fff; border: 1px solid #10b981; padding: 12px 16px; border-radius: 9px; font-size: 14px; font-weight: 700; cursor: pointer;">
            Registrar Entrada
          </button>
          <button type="button" onclick="registrarMovimentacaoManual('Saída')" style="flex: 1; background: #d97706; color: #fff; border: 1px solid #f59e0b; padding: 12px 16px; border-radius: 9px; font-size: 14px; font-weight: 700; cursor: pointer;">
            Registrar Saída
          </button>
        </div>
      `}
    </div>
  `;
}

async function registrarMovimentacaoManual(tipo) {
  const select = document.getElementById("selectAlunoMov");
  const cpfLimpo = limparCPF(select?.value);
  const aluno = alunos.find(a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpo);

  if (!aluno) {
    notificarSchoolControl("Selecione um aluno válido.", "erro");
    return;
  }

  const agora = new Date();
  const dia = dataDeHoje();
  const idDoc = `${dia}_${cpfLimpo}_${tipo}_${agora.getTime()}`;

  const novaMov = {
    id: idDoc,
    alunoId: aluno.id || cpfLimpo,
    cpf: formatarCPF(cpfLimpo),
    cpfLimpo,
    nome: aluno.nome,
    turma: aluno.turma,
    tipo,
    dataHora: agora.toISOString(),
    dia
  };

  if (temFirestore()) {
    try {
      const { doc, setDoc } = window.firebaseFirestore;
      await setDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, idDoc), {
        id: idDoc,
        aluno_id: novaMov.alunoId,
        cpf: novaMov.cpf,
        cpf_limpo: cpfLimpo,
        nome: novaMov.nome,
        turma: novaMov.turma,
        tipo: novaMov.tipo,
        data_hora: novaMov.dataHora,
        dia: novaMov.dia
      });
    } catch (erro) {
      console.error("Erro ao registrar movimentação no Firestore:", erro);
      notificarSchoolControl("Falha ao registrar no Firestore.", "erro");
      return;
    }
  }

  movimentacoes.unshift(novaMov);
  salvarMovimentacoesLocal();
  atualizarResumo();
  notificarSchoolControl(`${tipo} de ${aluno.nome} registrada!`);
}

// ==========================================
// TELA DE HISTÓRICO
// ==========================================

function mostrarHistorico() {
  telaAtualAdmin = "historico";
  const area = document.getElementById("areaConteudo");
  if (!area) return;

  const lista = [...movimentacoes].sort(
    (a, b) => new Date(b.dataHora || b.data_hora) - new Date(a.dataHora || a.data_hora)
  );

  const linhasHtml = lista.length === 0
    ? `<p style="color: #94a3b8; font-size: 13.5px;">Nenhuma movimentação registrada.</p>`
    : lista.map(m => {
      const isEntrada = m.tipo === "Entrada";
      const dataStr = new Date(m.dataHora || m.data_hora).toLocaleString("pt-BR");
      return `
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; padding: 12px 14px; border-radius: 10px; background: #080f1d; border: 1px solid #1e2f48;">
          <div>
            <strong style="color: #f8fafc; font-size: 14px; display: block;">${escaparHTML(m.nome)}</strong>
            <span style="color: #94a3b8; font-size: 12.5px;">${escaparHTML(m.turma || "Sem turma")} • CPF: ${escaparHTML(m.cpf || "")} • ${escaparHTML(dataStr)}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${isEntrada ? "rgba(16, 185, 129, 0.16)" : "rgba(245, 158, 11, 0.16)"}; color: ${isEntrada ? "#6ee7b7" : "#fcd34d"}; border: 1px solid ${isEntrada ? "#10b981" : "#f59e0b"};">${escaparHTML(m.tipo)}</span>
            <button type="button" onclick="excluirMovimentacao('${escaparHTML(m.id)}')" style="background: rgba(220, 38, 38, 0.16); color: #fca5a5; border: 1px solid #ef4444; padding: 6px 11px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;">
              Excluir
            </button>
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
      <div style="display: flex; gap: 10px; flex-wrap: wrap;">
        <button type="button" onclick="excluirHistoricoInteiro()" style="background: rgba(220, 38, 38, 0.18); color: #fca5a5; border: 1px solid #ef4444; padding: 9px 14px; border-radius: 9px; font-size: 13px; font-weight: 700; cursor: pointer;">
          Excluir histórico inteiro
        </button>
      </div>
    </div>

    <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px; display: flex; flex-direction: column; gap: 10px;">
      ${linhasHtml}
    </div>
  `;
}

async function excluirMovimentacao(idDoc) {
  const mov = movimentacoes.find(m => m.id === idDoc);
  if (!mov) {
    notificarSchoolControl("Movimentação não encontrada.", "erro");
    return;
  }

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
    } catch (erro) {
      console.error("Erro ao excluir movimentação no Firestore:", erro);
      notificarSchoolControl("Falha ao excluir no Firestore.", "erro");
      return;
    }
  }

  movimentacoes = movimentacoes.filter(m => m.id !== idDoc);
  salvarMovimentacoesLocal();
  atualizarResumo();
  atualizarTelaAtiva();
  notificarSchoolControl(`${mov.tipo} excluída com sucesso!`);
}

async function excluirHistoricoInteiro() {
  if (movimentacoes.length === 0) {
    notificarSchoolControl("Não há movimentações no histórico para excluir.", "erro");
    return;
  }

  const primeiraConfirmacao = await confirmarAcaoSchoolControl({
    titulo: "Excluir histórico inteiro",
    mensagem: `Isso vai apagar todas as ${movimentacoes.length} entradas e saídas registradas no Firestore e no painel.`,
    textoConfirmar: "Confirmar exclusão"
  });
  if (!primeiraConfirmacao) return;

  const segundaConfirmacao = await confirmarAcaoSchoolControl({
    titulo: "Confirmação final de exclusão",
    mensagem: "Essa ação não pode ser desfeita. Confirma a exclusão definitiva de todo o histórico?",
    textoConfirmar: "Confirmar exclusão"
  });
  if (!segundaConfirmacao) return;

  if (temFirestore()) {
    try {
      const { collection, getDocs, doc, deleteDoc } = window.firebaseFirestore;
      const snap = await getDocs(collection(window.firebaseDB, COL_MOVIMENTACOES));
      for (const d of snap.docs) {
        await deleteDoc(doc(window.firebaseDB, COL_MOVIMENTACOES, d.id));
      }
    } catch (erro) {
      console.error("Erro ao excluir histórico inteiro no Firestore:", erro);
      notificarSchoolControl("Falha ao limpar o histórico no Firestore.", "erro");
      return;
    }
  }

  movimentacoes = [];
  salvarMovimentacoesLocal();
  atualizarResumo();
  atualizarTelaAtiva();
  notificarSchoolControl("Histórico inteiro excluído com sucesso!");
}

function exportarCsvCompleto() {
  if (movimentacoes.length === 0) {
    notificarSchoolControl("Não há movimentações para exportar.", "erro");
    return;
  }

  const escaparCSV = valor => `"${String(valor ?? "").replace(/"/g, '""')}"`;
  const linhas = [
    ["Aluno", "CPF", "Turma", "Movimentação", "Data e horário"],
    ...movimentacoes.map(item => [
      item.nome,
      item.cpf || "",
      item.turma,
      item.tipo,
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

// ==========================================
// INICIALIZAÇÃO E ATALHOS DE TECLADO
// ==========================================

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (subModalDashboardAberto) fecharSubModalDashboard();
  else if (dashboardModalAberto) fecharModalDashboard();
});

document.addEventListener("DOMContentLoaded", verificarSessaoAdmin);