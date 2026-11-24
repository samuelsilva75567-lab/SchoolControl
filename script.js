// ==========================================
// SCHOOLCONTROL - PAINEL ADMINISTRATIVO (MODO LOCAL SEM SUPABASE)
// ==========================================

const EMAIL_PADRAO = "samuel.silva75567@aluno.seduc.pa.gov.br";
const SENHA_PADRAO = "ScH@94mK#2026pL";
const CHAVE_QR_PADRAO = "SCHOOLCONTROL-A30DC0FB-F9E9-467A-886D-542D9B820F67";

let telaAtualAdmin = "inicio";

function obterCredenciaisAdmin() {
    const salvo = JSON.parse(localStorage.getItem("schoolcontrol_admin_credenciais") || "null");
    if (salvo && salvo.email && salvo.senha) {
        return salvo;
    }
    return { email: EMAIL_PADRAO, senha: SENHA_PADRAO };
}

// ==========================================
// NORMALIZAÇÃO DE CHAVE E URL DO QR CODE
// ==========================================

function extrairChaveQrAdmin(valorBruto) {
    const texto = String(valorBruto ?? "").trim();
    if (!texto) return "";

    if (texto.includes("http://") || texto.includes("https://") || texto.includes("?")) {
        try {
            const url = new URL(texto, window.location.href);
            const chaveParam =
                url.searchParams.get("chave") ||
                url.searchParams.get("token") ||
                url.searchParams.get("qr");
            if (chaveParam && chaveParam.trim()) {
                return chaveParam.trim();
            }
        } catch {
            // Se não for URL válida, segue como texto direto
        }
    }

    return texto;
}

function obterChaveQrAtualAdmin() {
    return CHAVE_QR_PADRAO;
}

function obterBaseUrlPainel() {
    return window.location.href
        .replace(/index\.html.*$/, "")
        .replace(/[?#].*$/, "")
        .replace(/\/$/, "");
}

// ==========================================
// COMPONENTES VISUAIS PERSONALIZADOS (CANTO INFERIOR DIREITO)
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
                <button
                    type="button"
                    id="scBtnCancelarConfirmacao"
                    style="
                        background: #0f172a;
                        border: 1px solid #334155;
                        color: #cbd5e1;
                        padding: 9px 16px;
                        border-radius: 8px;
                        font-size: 13px;
                        font-weight: 600;
                        cursor: pointer;
                    "
                >
                    ${escaparHTML(textoCancelar)}
                </button>
                <button
                    type="button"
                    id="scBtnAceitarConfirmacao"
                    style="
                        background: #dc2626;
                        border: 1px solid #ef4444;
                        color: #ffffff;
                        padding: 9px 18px;
                        border-radius: 8px;
                        font-size: 13px;
                        font-weight: 700;
                        cursor: pointer;
                        box-shadow: 0 4px 14px rgba(220, 38, 38, 0.35);
                    "
                >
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

    badge.textContent = "● Modo local ativo (sem servidor externo)";
    badge.style.background = "rgba(59, 130, 246, 0.15)";
    badge.style.color = "#93c5fd";
    badge.style.borderColor = "#3b82f6";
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
        garantirBotoesRodapeAdmin();
        atualizarIndicadorNuvem();
        atualizarResumo();
        mostrarTelaInicio();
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
// MODAL: MUDAR SENHA DE ADMIN (COM SENHA ANTIGA)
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

document.getElementById("formDefinirNovaSenha")?.addEventListener("submit", function (event) {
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

    localStorage.setItem(
        "schoolcontrol_admin_credenciais",
        JSON.stringify({ email: novoEmail, senha: novaSenha })
    );

    fecharModalMudarSenha();
    notificarSchoolControl("Senha de administrador alterada com sucesso!");
});


// ==========================================
// 1. DADOS DOS ALUNOS, CPF E MOVIMENTAÇÕES (LOCAL)
// ==========================================

let alunos = [];
let movimentacoes = [];

try {
    alunos = JSON.parse(localStorage.getItem("schoolcontrol_alunos")) || [];
    movimentacoes = JSON.parse(localStorage.getItem("schoolcontrol_movimentacoes")) || [];
} catch {
    alunos = [];
    movimentacoes = [];
}

function salvarAlunosLocal() {
    localStorage.setItem("schoolcontrol_alunos", JSON.stringify(alunos));
}

function salvarMovimentacoesLocal() {
    localStorage.setItem("schoolcontrol_movimentacoes", JSON.stringify(movimentacoes));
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


// ==========================================
// 2. ATUALIZAR CONTADORES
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


// ==========================================
// 3. NAVEGAÇÃO
// ==========================================

function abrirTela(tela) {
    telaAtualAdmin = tela;
    const area = document.getElementById("areaConteudo");
    if (!area) return;

    if (tela === "inicio") mostrarTelaInicio();
    else if (tela === "alunos") mostrarTelaAlunos();
    else if (tela === "entrada") mostrarTelaMovimentacao();
    else if (tela === "historico") mostrarHistorico();
    else if (tela === "relatorios") mostrarRelatorios();
}


// ==========================================
// 4. TELA INICIAL - DASHBOARD OPERACIONAL
// ==========================================

function calcularMetricasDashboard() {
    const hoje = dataDeHoje();
    const hojeBR = new Date().toLocaleDateString("pt-BR");
    const movsHoje = movimentacoes.filter(m => m.dia === hoje || m.dia === hojeBR);

    const ordenadas = [...movsHoje].sort(
        (a, b) => new Date(a.dataHora || a.data_hora) - new Date(b.dataHora || b.data_hora)
    );

    const estadoPorAluno = {};
    let entradasHoje = 0;
    let saidasHoje = 0;

    ordenadas.forEach(m => {
        const chave = limparCPF(m.cpfLimpo || m.cpf_limpo || m.cpf) || m.alunoId || m.aluno_id || m.nome;
        if (m.tipo === "Entrada") {
            entradasHoje++;
            estadoPorAluno[chave] = { presente: true, turma: m.turma || "Sem turma" };
        } else if (m.tipo === "Saída") {
            saidasHoje++;
            estadoPorAluno[chave] = { presente: false, turma: m.turma || "Sem turma" };
        }
    });

    const presentesAgora = Object.values(estadoPorAluno).filter(item => item.presente).length;

    const porTurma = {};
    alunos.forEach(aluno => {
        const turma = (aluno.turma || "Sem turma").trim();
        if (!porTurma[turma]) porTurma[turma] = { total: 0, presentes: 0 };
        porTurma[turma].total++;

        const chave = limparCPF(aluno.cpfLimpo || aluno.cpf) || aluno.id || aluno.nome;
        if (estadoPorAluno[chave]?.presente) {
            porTurma[turma].presentes++;
        }
    });

    const ultimas5 = [...movimentacoes]
        .sort((a, b) => new Date(b.dataHora || b.data_hora) - new Date(a.dataHora || a.data_hora))
        .slice(0, 5);

    return {
        hoje,
        hojeBR,
        movsHoje,
        presentesAgora,
        entradasHoje,
        saidasHoje,
        totalCadastrados: alunos.length,
        porTurma,
        ultimas5
    };
}

function mostrarTelaInicio() {
    telaAtualAdmin = "inicio";
    const area = document.getElementById("areaConteudo");
    if (!area) return;

    const dados = calcularMetricasDashboard();
    const taxaEntrada = dados.totalCadastrados > 0
        ? Math.round((dados.entradasHoje / dados.totalCadastrados) * 100)
        : 0;

    const feedHtml = dados.ultimas5.length === 0
        ? `<p style="color: #94a3b8; font-size: 13.5px;">Nenhuma movimentação registrada até o momento.</p>`
        : dados.ultimas5.map(m => {
            const isEntrada = m.tipo === "Entrada";
            const hora = new Date(m.dataHora || m.data_hora).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit"
            });
            return `
                <div style="
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 10px;
                    padding: 11px 13px;
                    border-radius: 10px;
                    background: #080f1d;
                    border: 1px solid #1e2f48;
                ">
                    <div>
                        <strong style="color: #f8fafc; font-size: 14px; display: block;">${escaparHTML(m.nome)}</strong>
                        <span style="color: #94a3b8; font-size: 12px;">${escaparHTML(m.turma || "Sem turma")} • ${escaparHTML(hora)}</span>
                    </div>
                    <span style="
                        padding: 4px 10px;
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

    const turmasNomes = Object.keys(dados.porTurma).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const turmasHtml = turmasNomes.length === 0
        ? `<p style="color: #94a3b8; font-size: 13.5px;">Cadastre alunos para visualizar a presença por turma.</p>`
        : turmasNomes.map(turma => {
            const info = dados.porTurma[turma];
            const pct = info.total > 0 ? Math.round((info.presentes / info.total) * 100) : 0;
            return `
                <div style="margin-bottom: 12px;">
                    <div style="display: flex; justify-content: space-between; font-size: 13px; color: #cbd5e1; margin-bottom: 5px;">
                        <strong>${escaparHTML(turma)}</strong>
                        <span style="color: #94a3b8;">${info.presentes}/${info.total} presentes (${pct}%)</span>
                    </div>
                    <div style="width: 100%; height: 8px; background: #080f1d; border-radius: 999px; overflow: hidden;">
                        <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #2563eb, #38bdf8); border-radius: 999px;"></div>
                    </div>
                </div>
            `;
        }).join("");

    area.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 20px;">
            <div>
                <h2 style="margin-bottom: 4px;">Dashboard Operacional</h2>
                <p style="font-size: 13.5px; color: #94a3b8;">
                    Data: <strong>${escaparHTML(dados.hojeBR)}</strong> • QR Code oficial fixo ativo
                </p>
            </div>

            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                <button
                    type="button"
                    onclick="abrirTela('alunos')"
                    style="background: #2563eb; color: #fff; border: none; padding: 10px 14px; border-radius: 9px; font-size: 13px; font-weight: 700; cursor: pointer;"
                >
                    + Cadastrar aluno
                </button>
                <button
                    type="button"
                    onclick="abrirTela('entrada')"
                    style="background: #0b1729; color: #e2e8f0; border: 1px solid #29415f; padding: 10px 14px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;"
                >
                    Entrada / Saída manual
                </button>
                <button
                    type="button"
                    onclick="abrirPaginaQrCode()"
                    style="background: #0b1729; color: #6ee7b7; border: 1px solid #10b981; padding: 10px 14px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;"
                >
                    Abrir tela do QR ↗
                </button>
                <button
                    type="button"
                    onclick="exportarCsvHojeAdmin()"
                    style="background: #0b1729; color: #93c5fd; border: 1px solid #3b82f6; padding: 10px 14px; border-radius: 9px; font-size: 13px; font-weight: 600; cursor: pointer;"
                >
                    Exportar CSV hoje
                </button>
            </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; margin-bottom: 22px;">
            <div style="background: linear-gradient(145deg, #0b1729, #132847); border: 1px solid #3b82f6; border-radius: 12px; padding: 16px;">
                <span style="font-size: 12px; color: #93c5fd; font-weight: 600;">Presentes na escola agora</span>
                <div style="font-size: 28px; font-weight: 700; color: #ffffff; margin: 6px 0 2px;">${dados.presentesAgora}</div>
                <span style="font-size: 11.5px; color: #94a3b8;">Entrada hoje sem saída</span>
            </div>

            <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 16px;">
                <span style="font-size: 12px; color: #94a3b8; font-weight: 600;">Entradas hoje</span>
                <div style="font-size: 28px; font-weight: 700; color: #6ee7b7; margin: 6px 0 2px;">${dados.entradasHoje}</div>
                <span style="font-size: 11.5px; color: #94a3b8;">${taxaEntrada}% da base cadastrada</span>
            </div>

            <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 16px;">
                <span style="font-size: 12px; color: #94a3b8; font-weight: 600;">Saídas hoje</span>
                <div style="font-size: 28px; font-weight: 700; color: #fcd34d; margin: 6px 0 2px;">${dados.saidasHoje}</div>
                <span style="font-size: 11.5px; color: #94a3b8;">Registros de saída do dia</span>
            </div>

            <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 16px;">
                <span style="font-size: 12px; color: #94a3b8; font-weight: 600;">Alunos cadastrados</span>
                <div style="font-size: 28px; font-weight: 700; color: #60a5fa; margin: 6px 0 2px;">${dados.totalCadastrados}</div>
                <span style="font-size: 11.5px; color: #94a3b8;">Total na base ativa</span>
            </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 18px;">
            <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
                    <h3 style="margin: 0; font-size: 16px;">Últimas 5 movimentações</h3>
                    <span style="font-size: 11px; font-weight: 700; color: #6ee7b7; background: rgba(16, 185, 129, 0.14); padding: 3px 8px; border-radius: 999px;">AO VIVO</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    ${feedHtml}
                </div>
            </div>

            <div style="background: #0b1729; border: 1px solid #233b5b; border-radius: 12px; padding: 18px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
                    <h3 style="margin: 0; font-size: 16px;">Presença agora por turma</h3>
                    <span style="font-size: 12px; color: #94a3b8;">Tempo real</span>
                </div>
                <div>
                    ${turmasHtml}
                </div>
            </div>
        </div>
    `;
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
// 5. TELA DE ALUNOS (CADASTRO E EXCLUSÃO INDIVIDUAL)
// ==========================================

function mostrarTelaAlunos() {
    telaAtualAdmin = "alunos";
    const area = document.getElementById("areaConteudo");

    area.innerHTML = `
        <h2>Gestão de Alunos</h2>
        <p>Cadastre, consulte ou exclua alunos pelo CPF válido.</p>

        <form id="formAluno">
            <label>Nome do aluno</label>
            <input type="text" id="nomeAluno" placeholder="Digite o nome" required>

            <label>Turma</label>
            <input type="text" id="turmaAluno" placeholder="Ex: 8º ano A" required>

            <label>CPF válido</label>
            <input type="text" id="cpfAluno" inputmode="numeric" maxlength="14" placeholder="000.000.000-00" required>

            <button type="submit">Cadastrar aluno</button>
        </form>

        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 20px; flex-wrap: wrap; gap: 10px;">
            <h3 style="margin: 0;">Alunos cadastrados (${alunos.length})</h3>
            ${alunos.length > 0 ? `<button type="button" onclick="excluirTodosAlunos()" style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; color: #fca5a5;">Excluir todos os alunos</button>` : ""}
        </div>
        <div id="listaAlunos" style="margin-top: 12px;"></div>
    `;

    const inputCpf = document.getElementById("cpfAluno");
    inputCpf.addEventListener("input", function () {
        inputCpf.value = formatarCPF(inputCpf.value);
    });

    document.getElementById("formAluno").addEventListener("submit", cadastrarAluno);
    atualizarListaAlunos();
}

function cadastrarAluno(event) {
    event.preventDefault();

    const nome = document.getElementById("nomeAluno").value.trim();
    const turma = document.getElementById("turmaAluno").value.trim();
    const cpfLimpo = limparCPF(document.getElementById("cpfAluno").value);
    const cpfFormatado = formatarCPF(cpfLimpo);

    if (!nome || !turma || !cpfLimpo) {
        notificarSchoolControl("Preencha todos os campos.", "erro");
        return;
    }

    if (!validarCPF(cpfLimpo)) {
        notificarSchoolControl("CPF inválido. Digite um CPF válido com 11 números.", "erro");
        return;
    }

    if (alunos.some(aluno => limparCPF(aluno.cpf || aluno.cpfLimpo || aluno.matricula) === cpfLimpo)) {
        notificarSchoolControl("Esse CPF já está cadastrado.", "erro");
        return;
    }

    const novoAluno = {
        id: crypto.randomUUID(),
        nome,
        turma,
        cpf: cpfFormatado,
        cpfLimpo
    };

    alunos.push(novoAluno);
    salvarAlunosLocal();
    atualizarResumo();
    mostrarTelaAlunos();
    notificarSchoolControl("Aluno cadastrado com sucesso!");
}

async function excluirAlunoCompleto(cpfLimpoOuId) {
    const aluno = alunos.find(
        a => limparCPF(a.cpfLimpo || a.cpf) === cpfLimpoOuId || a.id === cpfLimpoOuId
    );
    if (!aluno) return;

    const aceitou = await confirmarAcaoSchoolControl({
        titulo: "Excluir aluno do sistema?",
        mensagem: `Deseja remover "${aluno.nome}" e apagar todo o histórico de entradas e saídas deste aluno?`,
        textoConfirmar: "Excluir aluno",
        textoCancelar: "Cancelar"
    });

    if (!aceitou) return;

    const cpfAlvo = limparCPF(aluno.cpfLimpo || aluno.cpf);

    alunos = alunos.filter(
        a => !(cpfAlvo ? limparCPF(a.cpfLimpo || a.cpf) === cpfAlvo : a.id === aluno.id)
    );
    movimentacoes = movimentacoes.filter(
        m => !(cpfAlvo ? limparCPF(m.cpfLimpo || m.cpf) === cpfAlvo : m.alunoId === aluno.id)
    );

    salvarAlunosLocal();
    salvarMovimentacoesLocal();
    atualizarResumo();

    if (telaAtualAdmin === "inicio") mostrarTelaInicio();
    if (telaAtualAdmin === "alunos") mostrarTelaAlunos();
    if (telaAtualAdmin === "historico") filtrarHistorico();
    if (telaAtualAdmin === "entrada") mostrarTelaMovimentacao();
    if (telaAtualAdmin === "relatorios") mostrarRelatorios();

    notificarSchoolControl(`"${aluno.nome}" foi removido de todo o sistema.`);
}

async function excluirTodosAlunos() {
    if (alunos.length === 0) return;

    const aceitou = await confirmarAcaoSchoolControl({
        titulo: "Excluir todos os alunos?",
        mensagem: "Essa ação removerá todos os alunos cadastrados e apagará todo o histórico do painel.",
        textoConfirmar: "Excluir tudo",
        textoCancelar: "Cancelar"
    });

    if (!aceitou) return;

    alunos = [];
    movimentacoes = [];
    salvarAlunosLocal();
    salvarMovimentacoesLocal();
    atualizarResumo();
    if (telaAtualAdmin === "inicio") mostrarTelaInicio();
    else mostrarTelaAlunos();
    notificarSchoolControl("Todos os alunos e registros foram excluídos!");
}

function atualizarListaAlunos() {
    const lista = document.getElementById("listaAlunos");
    if (!lista) return;

    if (alunos.length === 0) {
        lista.innerHTML = "<p>Nenhum aluno cadastrado ainda.</p>";
        return;
    }

    lista.innerHTML = alunos.map(aluno => {
        const identificador = limparCPF(aluno.cpfLimpo || aluno.cpf) || aluno.id;
        return `
            <div class="aluno-item" style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                <div>
                    <strong>${escaparHTML(aluno.nome)}</strong>
                    <p>Turma: ${escaparHTML(aluno.turma)}</p>
                    <p>CPF: ${escaparHTML(aluno.cpf || aluno.matricula || "Não informado")}</p>
                </div>
                <button
                    type="button"
                    onclick="excluirAlunoCompleto('${escaparHTML(identificador)}')"
                    style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; color: #fca5a5; padding: 8px 12px; border-radius: 8px; cursor: pointer;"
                >
                    Excluir aluno
                </button>
            </div>
        `;
    }).join("");
}


// ==========================================
// 6. TELA DE ENTRADA E SAÍDA MANUAL
// ==========================================

function mostrarTelaMovimentacao() {
    telaAtualAdmin = "entrada";
    const area = document.getElementById("areaConteudo");

    const opcoes = alunos.map(aluno => `
        <option value="${escaparHTML(aluno.id)}">
            ${escaparHTML(aluno.nome)} - ${escaparHTML(aluno.turma)}
        </option>
    `).join("");

    area.innerHTML = `
        <div class="cabecalho-movimentacao">
            <h2>Controle de Entrada e Saída</h2>
            <p>Selecione um aluno para registrar sua movimentação manualmente.</p>
        </div>

        <div class="painel-movimentacao">
            <form id="formMovimentacao" class="form-movimentacao">
                <div class="campo-aluno">
                    <label for="alunoMovimentacao">Selecionar aluno</label>
                    <select id="alunoMovimentacao" required>
                        <option value="">Escolha um aluno</option>
                        ${opcoes}
                    </select>
                </div>

                <div class="botoes-movimentacao">
                    <button type="submit" name="tipo" value="Entrada" class="botao-entrada" ${alunos.length === 0 ? "disabled" : ""}>
                        Registrar Entrada
                    </button>
                    <button type="submit" name="tipo" value="Saída" class="botao-saida" ${alunos.length === 0 ? "disabled" : ""}>
                        Registrar Saída
                    </button>
                </div>
            </form>
        </div>

        <div class="area-recentes">
            <h3>Movimentações Recentes</h3>
            <div id="movimentacoesRecentes"></div>
        </div>
    `;

    document.getElementById("formMovimentacao").addEventListener("submit", registrarMovimentacao);
    mostrarMovimentacoesRecentes();
}

function registrarMovimentacao(event) {
    event.preventDefault();
    const tipo = event.submitter?.value;
    const alunoId = document.getElementById("alunoMovimentacao").value;
    const aluno = alunos.find(item => item.id === alunoId);

    if (!aluno || (tipo !== "Entrada" && tipo !== "Saída")) {
        notificarSchoolControl("Selecione um aluno válido.", "erro");
        return;
    }

    const agora = new Date();
    const hoje = dataDeHoje();
    const cpfLimpo = limparCPF(aluno.cpf || aluno.cpfLimpo);
    const chaveId = cpfLimpo ? `${hoje}_${cpfLimpo}_${tipo}` : crypto.randomUUID();

    const novoRegistro = {
        id: chaveId,
        alunoId: aluno.id,
        cpf: aluno.cpf || "",
        cpfLimpo,
        nome: aluno.nome,
        turma: aluno.turma,
        tipo,
        dataHora: agora.toISOString(),
        dia: hoje
    };

    movimentacoes = movimentacoes.filter(m => m.id !== novoRegistro.id);
    movimentacoes.unshift(novoRegistro);
    salvarMovimentacoesLocal();
    atualizarResumo();
    mostrarTelaMovimentacao();
    notificarSchoolControl(`${tipo} registrada com sucesso!`);
}

function mostrarMovimentacoesRecentes() {
    const lista = document.getElementById("movimentacoesRecentes");
    if (!lista) return;

    const recentes = movimentacoes.slice(0, 10);
    if (recentes.length === 0) {
        lista.innerHTML = "<p>Nenhuma movimentação registrada.</p>";
        return;
    }

    lista.innerHTML = recentes.map(item => `
        <div class="aluno-item">
            <strong>${escaparHTML(item.nome)}</strong>
            <p>Turma: ${escaparHTML(item.turma)}</p>
            <p>Tipo: ${escaparHTML(item.tipo)}</p>
            <p>Data e horário: ${new Date(item.dataHora).toLocaleString("pt-BR")}</p>
        </div>
    `).join("");
}


// ==========================================
// 7. HISTÓRICO (EXCLUIR 1 OU EXCLUIR TUDO DE TODAS AS ABAS)
// ==========================================

function mostrarHistorico() {
    telaAtualAdmin = "historico";
    const area = document.getElementById("areaConteudo");

    area.innerHTML = `
        <div class="cabecalho-historico">
            <h2>Histórico de Movimentações</h2>
            <p>Consulte e gerencie todas as entradas e saídas dos alunos.</p>
        </div>

        <div class="painel-historico">
            <div class="topo-historico">
                <h3>Registros realizados</h3>
                <span class="total-registros" id="totalHistorico">${movimentacoes.length} registros</span>
            </div>

            <input type="text" id="pesquisaHistorico" placeholder="Pesquisar aluno pelo nome..." oninput="filtrarHistorico()">

            <select id="filtroTipoHistorico" onchange="filtrarHistorico()">
                <option value="">Todas as movimentações</option>
                <option value="Entrada">Somente entradas</option>
                <option value="Saída">Somente saídas</option>
            </select>

            <button type="button" onclick="limparHistorico()" style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; color: #fca5a5;">
                Limpar histórico e alunos
            </button>

            <div class="tabela-responsiva">
                <table class="tabela-historico">
                    <thead>
                        <tr>
                            <th>Aluno</th>
                            <th>Turma</th>
                            <th>Movimentação</th>
                            <th>Data e horário</th>
                            <th>Ação</th>
                        </tr>
                    </thead>
                    <tbody id="corpoHistorico"></tbody>
                </table>
            </div>
        </div>
    `;

    filtrarHistorico();
}

function filtrarHistorico() {
    const campoPesquisa = document.getElementById("pesquisaHistorico");
    const campoTipo = document.getElementById("filtroTipoHistorico");
    const corpo = document.getElementById("corpoHistorico");
    const total = document.getElementById("totalHistorico");

    if (!campoPesquisa || !campoTipo || !corpo || !total) return;

    const pesquisa = campoPesquisa.value.toLowerCase().trim();
    const tipo = campoTipo.value;

    const filtradas = movimentacoes.filter(item => {
        const nomeCombina = item.nome.toLowerCase().includes(pesquisa);
        const tipoCombina = tipo === "" || item.tipo === tipo;
        return nomeCombina && tipoCombina;
    });

    total.textContent = `${filtradas.length} registros`;

    if (filtradas.length === 0) {
        corpo.innerHTML = `<tr><td colspan="5" class="historico-vazio">Nenhuma movimentação encontrada.</td></tr>`;
        return;
    }

    corpo.innerHTML = filtradas.map(item => `
        <tr>
            <td>${escaparHTML(item.nome)}</td>
            <td>${escaparHTML(item.turma)}</td>
            <td>
                <span class="status-movimentacao ${item.tipo === "Entrada" ? "status-entrada" : "status-saida"}">
                    ${escaparHTML(item.tipo)}
                </span>
            </td>
            <td>${new Date(item.dataHora).toLocaleString("pt-BR")}</td>
            <td>
                <button
                    type="button"
                    onclick="excluirRegistroUnico('${escaparHTML(item.id)}')"
                    style="background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; color: #fca5a5; padding: 5px 10px; border-radius: 6px; font-size: 12px; cursor: pointer;"
                >
                    Excluir
                </button>
            </td>
        </tr>
    `).join("");
}

async function excluirRegistroUnico(registroId) {
    const registro = movimentacoes.find(m => m.id === registroId);
    if (!registro) return;

    const aceitou = await confirmarAcaoSchoolControl({
        titulo: `Excluir registro de ${registro.tipo}?`,
        mensagem: `Deseja apagar o registro de ${registro.tipo} de "${registro.nome}"?`,
        textoConfirmar: "Excluir registro",
        textoCancelar: "Cancelar"
    });

    if (!aceitou) return;

    movimentacoes = movimentacoes.filter(m => m.id !== registroId);
    salvarMovimentacoesLocal();

    const cpfAlvo = limparCPF(registro.cpfLimpo || registro.cpf);
    const aindaTemRegistros = movimentacoes.some(
        m => (cpfAlvo ? limparCPF(m.cpfLimpo || m.cpf) === cpfAlvo : m.alunoId === registro.alunoId)
    );

    if (!aindaTemRegistros) {
        const removerAluno = await confirmarAcaoSchoolControl({
            titulo: "Remover aluno também?",
            mensagem: `"${registro.nome}" não possui mais movimentações. Deseja removê-lo também da aba Alunos e de todo o sistema?`,
            textoConfirmar: "Remover aluno",
            textoCancelar: "Manter cadastro"
        });

        if (removerAluno) {
            alunos = alunos.filter(
                a => !(cpfAlvo ? limparCPF(a.cpfLimpo || a.cpf) === cpfAlvo : a.id === registro.alunoId)
            );
            salvarAlunosLocal();
        }
    }

    filtrarHistorico();
    atualizarResumo();
    notificarSchoolControl("Registro excluído com sucesso!");
}

async function limparHistorico() {
    if (movimentacoes.length === 0 && alunos.length === 0) {
        notificarSchoolControl("O histórico e a lista de alunos já estão vazios.");
        return;
    }

    const aceitou = await confirmarAcaoSchoolControl({
        titulo: "Limpar histórico e alunos?",
        mensagem: "Tem certeza que deseja apagar TODO o histórico e remover TODOS os alunos de todas as abas?",
        textoConfirmar: "Limpar tudo",
        textoCancelar: "Cancelar"
    });

    if (!aceitou) return;

    movimentacoes = [];
    alunos = [];
    salvarMovimentacoesLocal();
    salvarAlunosLocal();
    filtrarHistorico();
    atualizarResumo();
    notificarSchoolControl("Histórico e alunos apagados de todas as abas!");
}

function mostrarRelatorios() {
    telaAtualAdmin = "relatorios";
    const area = document.getElementById("areaConteudo");
    const hoje = dataDeHoje();
    const registrosHoje = movimentacoes.filter(item => item.dia === hoje);
    const entradasHoje = registrosHoje.filter(item => item.tipo === "Entrada").length;
    const saidasHoje = registrosHoje.filter(item => item.tipo === "Saída").length;

    area.innerHTML = `
        <div class="cabecalho-relatorios">
            <h2>Relatórios Escolares</h2>
            <p>Consulte e exporte as movimentações do SchoolControl.</p>
        </div>

        <div class="painel-relatorios">
            <div class="cartoes-relatorios">
                <div class="cartao-relatorio"><h3>Alunos cadastrados</h3><strong>${alunos.length}</strong></div>
                <div class="cartao-relatorio"><h3>Entradas de hoje</h3><strong>${entradasHoje}</strong></div>
                <div class="cartao-relatorio"><h3>Saídas de hoje</h3><strong>${saidasHoje}</strong></div>
                <div class="cartao-relatorio"><h3>Total de movimentações</h3><strong>${movimentacoes.length}</strong></div>
            </div>

            <div class="filtros-relatorio">
                <h3>Filtrar por período</h3>
                <label for="dataInicialRelatorio">Data inicial</label>
                <input type="date" id="dataInicialRelatorio">
                <label for="dataFinalRelatorio">Data final</label>
                <input type="date" id="dataFinalRelatorio">

                <div class="botoes-relatorio">
                    <button type="button" onclick="aplicarFiltrosRelatorio()">Filtrar</button>
                    <button type="button" onclick="limparFiltrosRelatorio()">Limpar filtros</button>
                    <button type="button" onclick="exportarRelatorioCSV()">Exportar relatório CSV</button>
                </div>
            </div>

            <div id="resultadoFiltroRelatorio" class="resultado-relatorio">
                <p>Selecione as datas para consultar as movimentações.</p>
            </div>
        </div>
    `;
}

function aplicarFiltrosRelatorio() {
    const inicial = document.getElementById("dataInicialRelatorio").value;
    const final = document.getElementById("dataFinalRelatorio").value;
    const resultado = document.getElementById("resultadoFiltroRelatorio");

    if (!inicial || !final || inicial > final) {
        notificarSchoolControl("Verifique as datas informadas.", "erro");
        return;
    }

    const filtradas = movimentacoes.filter(item => item.dia >= inicial && item.dia <= final);
    const entradas = filtradas.filter(item => item.tipo === "Entrada").length;
    const saidas = filtradas.filter(item => item.tipo === "Saída").length;

    resultado.innerHTML = `
        <h3>Resultado do período</h3>
        <p>Movimentações encontradas: <strong>${filtradas.length}</strong></p>
        <p>Entradas: <strong>${entradas}</strong></p>
        <p>Saídas: <strong>${saidas}</strong></p>
    `;
}

function limparFiltrosRelatorio() {
    document.getElementById("dataInicialRelatorio").value = "";
    document.getElementById("dataFinalRelatorio").value = "";
    document.getElementById("resultadoFiltroRelatorio").innerHTML = "<p>Selecione as datas para consultar as movimentações.</p>";
}

function exportarRelatorioCSV() {
    const inicial = document.getElementById("dataInicialRelatorio")?.value || "";
    const final = document.getElementById("dataFinalRelatorio")?.value || "";

    const registros = movimentacoes.filter(item => {
        if (!inicial && !final) return true;
        return item.dia >= inicial && item.dia <= final;
    });

    if (registros.length === 0) {
        notificarSchoolControl("Não existem movimentações para exportar.", "erro");
        return;
    }

    const escaparCSV = valor => `"${String(valor ?? "").replace(/"/g, '""')}"`;
    const linhas = [
        ["Aluno", "CPF", "Turma", "Movimentação", "Data e horário"],
        ...registros.map(item => [
            item.nome,
            item.cpf || "",
            item.turma,
            item.tipo,
            new Date(item.dataHora).toLocaleString("pt-BR")
        ])
    ];

    const csv = "\uFEFF" + linhas.map(l => l.map(escaparCSV).join(";")).join("\n");
    const arquivo = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(arquivo);
    const link = document.createElement("a");
    link.href = url;
    link.download = "relatorio-schoolcontrol.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
}


// ==========================================
// 8. INICIALIZAÇÃO
// ==========================================

verificarSessaoAdmin();