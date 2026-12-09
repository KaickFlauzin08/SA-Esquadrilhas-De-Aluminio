<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../Components/Sidebar.vue'
import { getToken, getUsuario } from '../utils/auth'
import UserMenu from '../Components/UserMenu.vue'

type StatusKey = 'medicao' | 'producao' | 'liberacao' | 'instalacao' | 'concluido'
type Aba = 'todos' | 'medicao' | 'producao' | 'liberacao' | 'instalacao'

interface Projeto {
  id: string
  rawId: number
  orcamentoId: number
  titulo: string
  descricao: string
  cliente: string
  dataEntrada: string // ISO (yyyy-mm-dd)
  prazoEntrega: string
  statusKey: StatusKey
  statusApi: string
  etapaNumero: number
  etapaTitulo: string
  valor: number
  tecnicoId: number | null
  tecnicoNome: string
  bloqueado: boolean
}

interface UsuarioApi {
  id: number
  nome: string
  perfil: string
  ativo: boolean
}

interface EtapaChecklist {
  codigo: string
  numero: number
  titulo: string
  descricaoCurta: string
  botaoConcluir: string
  proximaEtapa: string | null
}

/* ---------- Etapas do Projeto ---------- */
const ETAPAS: EtapaChecklist[] = [
  {
    codigo: 'AGUARDANDO_MEDICAO',
    numero: 1,
    titulo: 'Medição Final',
    descricaoCurta: 'Conferência técnica dos vãos na obra',
    botaoConcluir: 'Concluir Medição Final',
    proximaEtapa: 'EM_PRODUCAO',
  },
  {
    codigo: 'EM_PRODUCAO',
    numero: 2,
    titulo: 'Produção',
    descricaoCurta: 'Corte, usinagem e montagem na fábrica',
    botaoConcluir: 'Concluir Produção',
    proximaEtapa: 'LIBERADO',
  },
  {
    codigo: 'LIBERADO',
    numero: 3,
    titulo: 'Expedição',
    descricaoCurta: 'Checklist validado e liberado para entrega',
    botaoConcluir: 'Iniciar Instalação em Campo',
    proximaEtapa: 'EM_INSTALACAO',
  },
  {
    codigo: 'EM_INSTALACAO',
    numero: 4,
    titulo: 'Instalação',
    descricaoCurta: 'Montagem e acabamento na residência',
    botaoConcluir: 'Concluir Obra (Finalizar)',
    proximaEtapa: 'CONCLUIDO',
  },
  {
    codigo: 'CONCLUIDO',
    numero: 5,
    titulo: 'Concluído',
    descricaoCurta: 'Obra entregue e validada no painel do Gestor',
    botaoConcluir: '',
    proximaEtapa: null,
  },
]

const fluxoStatus = ETAPAS.map((e) => e.codigo)

const router = useRouter()
const API_URL =
  import.meta.env.VITE_API_URL ||
  'https://metalicasapi-b4hsf7d3g3czf4fp.chilecentral-01.azurewebsites.net/api'
const usuarioLogado = getUsuario()
const isGestor = computed(() => usuarioLogado?.roles?.toUpperCase() === 'GESTOR')
const nomeUsuario = computed(() => usuarioLogado?.nome || 'Usuário')

const projetos = ref<Projeto[]>([])
const tecnicos = ref<UsuarioApi[]>([])
const carregando = ref(false)
const notificacoes = ref(0)

/* ---------- Modais de Visualização / Edição / Exclusão ---------- */
const projetoSelecionado = ref<Projeto | null>(null)
const itensOrcamento = ref<any[]>([])
const modalModo = ref<'visualizar' | 'editar' | null>(null)
const salvandoEdicao = ref(false)
const salvandoEtapa = ref(false)
const observacaoEtapa = ref('')
const formEdicao = ref({
  statusProducao: 'AGUARDANDO_MEDICAO',
  tecnicoId: '' as string | number,
  prazoFinalEntrega: '',
})

const projetoParaExcluir = ref<Projeto | null>(null)
const excluindoProjeto = ref(false)

/* ---------- Stepper (usado no modal e na tabela) ---------- */
const statusExibido = computed<string>(() =>
  modalModo.value === 'editar'
    ? formEdicao.value.statusProducao
    : projetoSelecionado.value?.statusApi || 'AGUARDANDO_MEDICAO'
)

function indiceEtapa(codigo: string): number {
  const s = (codigo || '').toUpperCase()
  const idx = ETAPAS.findIndex((e) => e.codigo === s)
  if (idx >= 0) return idx
  if (s.includes('PRODU')) return 1
  if (s.includes('LIBER') || s.includes('EXPED')) return 2
  if (s.includes('INSTAL')) return 3
  if (s.includes('CONCLU') || s.includes('FINAL')) return 4
  return 0
}

function obterEtapaPorCodigo(codigo: string): EtapaChecklist {
  return ETAPAS[indiceEtapa(codigo)]!
}

const etapaIdx = computed(() => indiceEtapa(statusExibido.value))
const etapaAtualObj = computed<EtapaChecklist>(() => ETAPAS[etapaIdx.value]!)
const obraConcluida = computed(() => statusExibido.value === 'CONCLUIDO')
const projetoBloqueado = computed(() => projetoSelecionado.value?.bloqueado ?? false)

function etapaFeita(idx: number, codigoStatus = statusExibido.value) {
  return idx < indiceEtapa(codigoStatus) || codigoStatus === 'CONCLUIDO'
}
function etapaAtiva(idx: number, codigoStatus = statusExibido.value) {
  return idx === indiceEtapa(codigoStatus) && codigoStatus !== 'CONCLUIDO'
}

function etapaDesabilitada(idx: number): boolean {
  if (modalModo.value !== 'editar' || salvandoEdicao.value) return true
  const p = projetoSelecionado.value
  if (p?.statusApi === 'CONCLUIDO') return true
  return !!p?.bloqueado && idx > indiceEtapa(p.statusApi)
}

function selecionarEtapaEdicao(idx: number) {
  if (etapaDesabilitada(idx)) return
  formEdicao.value.statusProducao = ETAPAS[idx]!.codigo
}

function mapearStatusKey(codigo: string): StatusKey {
  const idx = indiceEtapa(codigo)
  if (idx === 1) return 'producao'
  if (idx === 2) return 'liberacao'
  if (idx === 3) return 'instalacao'
  if (idx === 4) return 'concluido'
  return 'medicao'
}

async function carregarProjetos() {
  carregando.value = true
  try {
    const headers = { Authorization: `Bearer ${getToken()}` }

    const [resProj, resOrc, resReg, resUsers] = await Promise.all([
      fetch(`${API_URL}/projeto`, { headers }),
      fetch(`${API_URL}/orcamento`, { headers }),
      fetch(`${API_URL}/registroobra`, { headers }),
      fetch(`${API_URL}/user`, { headers }),
    ])

    const listaProjetos = resProj.ok ? await resProj.json() : []
    const listaOrcamentos = resOrc.ok ? await resOrc.json() : []
    const listaRegistros = resReg.ok ? await resReg.json() : []
    const listaUsers: UsuarioApi[] = resUsers.ok ? await resUsers.json() : []

    tecnicos.value = listaUsers.filter(
      (u) => u.ativo && u.perfil?.toUpperCase() === 'TECNICO_CAMPO'
    )

    // Ocorrências em aberto alimentam o badge do sino
    notificacoes.value = listaRegistros.filter((r: any) => !r.resolvido).length

    const mapaOrc = new Map<number, any>()
    for (const o of listaOrcamentos) mapaOrc.set(o.id, o)

    const mapaUsers = new Map<number, UsuarioApi>()
    for (const u of listaUsers) mapaUsers.set(u.id, u)

    projetos.value = listaProjetos.map((p: any) => {
      const orc = mapaOrc.get(p.orcamentoId)
      const tec = p.tecnicoId ? mapaUsers.get(p.tecnicoId) : null
      const dataIso = (p.dataInicioContrato || new Date().toISOString()).slice(0, 10)
      const ano = dataIso.slice(0, 4)
      const etapa = obterEtapaPorCodigo(p.statusProducao || 'AGUARDANDO_MEDICAO')

      return {
        id: `#ESQ-${ano}-${String(p.id).padStart(3, '0')}`,
        rawId: p.id,
        orcamentoId: p.orcamentoId,
        titulo: orc?.enderecoObra || `Obra Orçamento #${p.orcamentoId}`,
        descricao: `${etapa.descricaoCurta}${tec ? ` • Téc. ${tec.nome}` : ''}`,
        cliente: orc?.nomeCliente || `Cliente #${p.orcamentoId}`,
        dataEntrada: dataIso,
        prazoEntrega: (p.prazoFinalEntrega || orc?.prazoEstimado || '').slice(0, 10),
        statusKey: mapearStatusKey(etapa.codigo),
        statusApi: etapa.codigo,
        etapaNumero: etapa.numero,
        etapaTitulo: etapa.titulo,
        valor: Number(orc?.valorTotal || 0),
        tecnicoId: p.tecnicoId ?? null,
        tecnicoNome: tec?.nome || 'Não designado',
        bloqueado: listaRegistros.some((r: any) => r.projetoId === p.id && !r.resolvido),
      }
    })
  } catch (err) {
    console.error('Erro ao buscar projetos da API:', err)
  } finally {
    carregando.value = false
  }
}

/* ---------- Estado da tela ---------- */
const abaAtiva = ref<Aba>('todos')
const filtroStatus = ref<'todos' | StatusKey>('todos')
const busca = ref('')
const ordemDesc = ref(true)
const pagina = ref(1)
const porPagina = 5

/* ---------- Cards de resumo ---------- */
const contagem = computed(() => {
  const c: Record<StatusKey, number> = {
    medicao: 0,
    producao: 0,
    liberacao: 0,
    instalacao: 0,
    concluido: 0,
  }
  for (const p of projetos.value) c[p.statusKey]++
  return c
})

const totalPedidos = computed(() => projetos.value.length)
const qtdExpedicaoInstalacao = computed(
  () => contagem.value.liberacao + contagem.value.instalacao
)
const pad = (n: number) => String(n).padStart(2, '0')

/* ---------- Filtro, busca, ordenação e paginação ---------- */
const filtrados = computed(() => {
  const termo = busca.value.trim().toLowerCase()
  let lista = projetos.value.filter((p) => {
    if (abaAtiva.value !== 'todos' && p.statusKey !== abaAtiva.value) return false
    if (filtroStatus.value !== 'todos' && p.statusKey !== filtroStatus.value) return false
    if (
      termo &&
      !`${p.id} ${p.titulo} ${p.descricao} ${p.cliente} ${p.etapaTitulo}`
        .toLowerCase()
        .includes(termo)
    )
      return false
    return true
  })
  lista = [...lista].sort((a, b) =>
    ordemDesc.value
      ? b.dataEntrada.localeCompare(a.dataEntrada)
      : a.dataEntrada.localeCompare(b.dataEntrada)
  )
  return lista
})

const totalPaginas = computed(() => Math.max(1, Math.ceil(filtrados.value.length / porPagina)))
const paginaAtual = computed(() => {
  const inicio = (pagina.value - 1) * porPagina
  return filtrados.value.slice(inicio, inicio + porPagina)
})
const paginasVisiveis = computed(() => {
  const janela = 3
  let inicio = Math.max(1, pagina.value - 1)
  const fim = Math.min(totalPaginas.value, inicio + janela - 1)
  inicio = Math.max(1, fim - janela + 1)
  return Array.from({ length: fim - inicio + 1 }, (_, i) => inicio + i)
})

watch([abaAtiva, filtroStatus, busca, ordemDesc], () => {
  pagina.value = 1
})

function irParaPagina(n: number) {
  pagina.value = Math.min(Math.max(1, n), totalPaginas.value)
}

/* ---------- Formatação ---------- */
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
function formatarData(iso: string) {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}
function iniciais(nome: string) {
  return (
    nome
      .split(' ')
      .filter((p) => p.length > 2)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join('') || nome.slice(0, 2).toUpperCase()
  )
}
const paleta = ['#2f5fd0', '#0f766e', '#b45309', '#7c3aed', '#be185d', '#475569']
function corAvatar(nome: string): string {
  let h = 0
  for (const ch of nome) h = (h * 31 + ch.charCodeAt(0)) % paleta.length
  return paleta[h] ?? '#475569'
}

/* ---------- Ações ---------- */
function novoProjeto() {
  router.push('/projetos/novo')
}

async function visualizar(p: Projeto) {
  projetoSelecionado.value = p
  modalModo.value = 'visualizar'
  itensOrcamento.value = []
  observacaoEtapa.value = ''

  try {
    const res = await fetch(`${API_URL}/orcamento/${p.orcamentoId}/itens`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
    if (res.ok) {
      itensOrcamento.value = await res.json()
    }
  } catch (err) {
    console.error('Erro ao buscar itens do orçamento:', err)
  }
}

function editar(p: Projeto) {
  projetoSelecionado.value = p
  formEdicao.value = {
    statusProducao: p.statusApi || 'AGUARDANDO_MEDICAO',
    tecnicoId: p.tecnicoId ?? '',
    prazoFinalEntrega: p.prazoEntrega || '',
  }
  modalModo.value = 'editar'
}

function solicitarExclusao(p: Projeto) {
  projetoParaExcluir.value = p
}

async function confirmarExclusao() {
  const p = projetoParaExcluir.value
  if (!p || excluindoProjeto.value) return

  excluindoProjeto.value = true
  try {
    const res = await fetch(`${API_URL}/projeto/${p.rawId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${getToken()}` },
    })

    if (!res.ok) {
      throw new Error(`Erro ao excluir projeto (${res.status})`)
    }

    projetoParaExcluir.value = null
    if (projetoSelecionado.value?.rawId === p.rawId) {
      modalModo.value = null
      projetoSelecionado.value = null
    }
    await carregarProjetos()
  } catch (err) {
    console.error('Erro ao excluir projeto:', err)
    alert('Não foi possível excluir este projeto. Verifique se há registros vinculados.')
  } finally {
    excluindoProjeto.value = false
  }
}

async function salvarEdicaoProjeto() {
  if (!projetoSelecionado.value || salvandoEdicao.value) return
  salvandoEdicao.value = true

  const p = projetoSelecionado.value
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }

  try {
    const novoStatus =
      p.statusApi === 'CONCLUIDO' ? 'CONCLUIDO' : formEdicao.value.statusProducao

    const payload: Record<string, any> = {
      statusProducao: novoStatus,
      prazoFinalEntrega: formEdicao.value.prazoFinalEntrega
        ? new Date(formEdicao.value.prazoFinalEntrega).toISOString()
        : null,
    }
    if (p.statusApi === 'AGUARDANDO_MEDICAO' && novoStatus !== 'AGUARDANDO_MEDICAO') {
      payload.dataMedicaoFinal = new Date().toISOString()
    }

    await fetch(`${API_URL}/projeto/${p.rawId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    })

    if (
      isGestor.value &&
      formEdicao.value.tecnicoId &&
      Number(formEdicao.value.tecnicoId) !== p.tecnicoId
    ) {
      await fetch(
        `${API_URL}/projeto/${p.rawId}/designar-tecnico/${formEdicao.value.tecnicoId}`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${getToken()}` },
        }
      )
    }

    modalModo.value = null
    await carregarProjetos()
  } catch (err) {
    console.error('Erro ao editar projeto:', err)
  } finally {
    salvandoEdicao.value = false
  }
}

/* Conclui a etapa atual (botão verde do stepper) e registra no histórico da obra */
async function concluirEtapaAtual() {
  const p = projetoSelecionado.value
  const etapa = etapaAtualObj.value
  if (!p || !etapa.proximaEtapa || salvandoEtapa.value || p.bloqueado) return

  salvandoEtapa.value = true
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }

  try {
    const payload: Record<string, any> = { statusProducao: etapa.proximaEtapa }
    if (p.statusApi === 'AGUARDANDO_MEDICAO') payload.dataMedicaoFinal = new Date().toISOString()

    const res = await fetch(`${API_URL}/projeto/${p.rawId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    })
    if (!res.ok) throw new Error('Falha ao atualizar etapa na API.')

    const obs = observacaoEtapa.value.trim()
    await fetch(`${API_URL}/registroobra/cadastrar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        projetoId: p.rawId,
        usuarioId: usuarioLogado?.id || 1,
        etapaProcesso: p.statusApi,
        tipoOcorrencia: 'NENHUMA',
        descricao: obs
          ? `${etapa.titulo}: ${obs}`
          : `Etapa "${etapa.titulo}" concluída por ${nomeUsuario.value}. Status atualizado para ${etapa.proximaEtapa}.`,
        fotoUrl: '',
        resolvido: true,
      }),
    })

    observacaoEtapa.value = ''
    await carregarProjetos()
    projetoSelecionado.value = projetos.value.find((x) => x.rawId === p.rawId) ?? null
  } catch (err) {
    console.error('Erro ao concluir etapa:', err)
  } finally {
    salvandoEtapa.value = false
  }
}

async function atualizarStatus(p: Projeto) {
  if (p.statusApi === 'CONCLUIDO' || p.bloqueado) return

  const idxAtual = fluxoStatus.indexOf(p.statusApi)
  if (idxAtual < 0 || idxAtual >= fluxoStatus.length - 1) return

  const etapaAtual = ETAPAS[idxAtual]!
  const proximoStatus = etapaAtual.proximaEtapa!
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }

  try {
    const payload: Record<string, any> = { statusProducao: proximoStatus }
    if (p.statusApi === 'AGUARDANDO_MEDICAO') payload.dataMedicaoFinal = new Date().toISOString()

    const res = await fetch(`${API_URL}/projeto/${p.rawId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    })

    if (res.ok) {
      await fetch(`${API_URL}/registroobra/cadastrar`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          projetoId: p.rawId,
          usuarioId: usuarioLogado?.id || 1,
          etapaProcesso: p.statusApi,
          tipoOcorrencia: 'NENHUMA',
          descricao: `Etapa "${etapaAtual.titulo}" concluída por ${nomeUsuario.value}. Status atualizado para ${proximoStatus}.`,
          fotoUrl: '',
          resolvido: true,
        }),
      })

      await carregarProjetos()
    }
  } catch (err) {
    console.error('Erro ao avançar status do projeto:', err)
  }
}

onMounted(() => {
  carregarProjetos()
})
</script>

<template>
  <div class="layout">
    <Sidebar />

    <div class="content">
      <!-- Cabeçalho -->
      <header class="topbar">
        <h1>Gestão de Projetos</h1>

        <div class="topbar__actions">
          <label class="search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input v-model="busca" type="search" placeholder="Buscar projeto, cliente ou etapa..." />
          </label>

          <button class="bell" type="button" aria-label="Notificações" @click="carregarProjetos" title="Ocorrências em aberto / Atualizar">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            <span v-if="notificacoes" class="bell__badge">{{ notificacoes }}</span>
          </button>

          <button class="btn-primary" type="button" @click="novoProjeto">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Novo Projeto
          </button>

          <UserMenu />
        </div>
      </header>

      <main class="main">
        <!-- Abas por Etapa + filtros -->
        <div class="toolbar">
          <div class="tabs" role="tablist">
            <button role="tab" :aria-selected="abaAtiva === 'todos'" :class="{ active: abaAtiva === 'todos' }" @click="abaAtiva = 'todos'">
              Todos
            </button>
            <button role="tab" :aria-selected="abaAtiva === 'medicao'" :class="{ active: abaAtiva === 'medicao' }" @click="abaAtiva = 'medicao'">
              {{ ETAPAS[0]!.titulo }}
              <span class="tabs__badge tabs__badge--medicao">{{ contagem.medicao }}</span>
            </button>
            <button role="tab" :aria-selected="abaAtiva === 'producao'" :class="{ active: abaAtiva === 'producao' }" @click="abaAtiva = 'producao'">
              {{ ETAPAS[1]!.titulo }}
              <span class="tabs__badge tabs__badge--producao">{{ contagem.producao }}</span>
            </button>
            <button role="tab" :aria-selected="abaAtiva === 'liberacao'" :class="{ active: abaAtiva === 'liberacao' }" @click="abaAtiva = 'liberacao'">
              {{ ETAPAS[2]!.titulo }}
              <span class="tabs__badge tabs__badge--liberacao">{{ contagem.liberacao }}</span>
            </button>
            <button role="tab" :aria-selected="abaAtiva === 'instalacao'" :class="{ active: abaAtiva === 'instalacao' }" @click="abaAtiva = 'instalacao'">
              {{ ETAPAS[3]!.titulo }}
              <span class="tabs__badge tabs__badge--instalacao">{{ contagem.instalacao }}</span>
            </button>
          </div>

          <div class="filters">
            <span class="filters__label">Filtrar por Etapa:</span>
            <select v-model="filtroStatus" class="select">
              <option value="todos">Todas Etapas</option>
              <option value="medicao">{{ ETAPAS[0]!.numero }}. {{ ETAPAS[0]!.titulo }}</option>
              <option value="producao">{{ ETAPAS[1]!.numero }}. {{ ETAPAS[1]!.titulo }}</option>
              <option value="liberacao">{{ ETAPAS[2]!.numero }}. {{ ETAPAS[2]!.titulo }}</option>
              <option value="instalacao">{{ ETAPAS[3]!.numero }}. {{ ETAPAS[3]!.titulo }}</option>
              <option value="concluido">{{ ETAPAS[4]!.numero }}. {{ ETAPAS[4]!.titulo }}</option>
            </select>
            <button
              class="icon-btn icon-btn--bordered"
              type="button"
              :title="ordemDesc ? 'Mais recentes primeiro' : 'Mais antigos primeiro'"
              aria-label="Alterar ordenação por data"
              @click="ordemDesc = !ordemDesc"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 5h10" />
                <path d="M11 9h7" />
                <path d="M11 13h4" />
                <path d="M3 17l3 3 3-3" />
                <path d="M6 18V4" />
              </svg>
            </button>
          </div>
        </div>

        <!-- Cards de resumo -->
        <section class="stats">
          <article class="stat">
            <span class="stat__icon stat__icon--blue">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M10 3a2 2 0 0 0-2 2v1H4a2 2 0 0 0-2 2v4h20V8a2 2 0 0 0-2-2h-4V5a2 2 0 0 0-2-2h-4zm0 2h4v1h-4V5zM2 14v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5h-8v1.5h-4V14H2z" /></svg>
            </span>
            <div>
              <p class="stat__label">Total de Projetos</p>
              <strong class="stat__value">{{ totalPedidos }}</strong>
            </div>
          </article>

          <article class="stat">
            <span class="stat__icon stat__icon--yellow">
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4 5v14a1 1 0 001 1h14M8 20v-3m4 3v-2m4 2v-3M4 9h3m-3 4h2m-2 4h3" />
              </svg>
            </span>
            <div>
              <p class="stat__label">{{ ETAPAS[0]!.titulo }}</p>
              <strong class="stat__value">{{ pad(contagem.medicao) }}</strong>
            </div>
          </article>

          <article class="stat">
            <span class="stat__icon stat__icon--indigo">
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </span>
            <div>
              <p class="stat__label">{{ ETAPAS[1]!.titulo }}</p>
              <strong class="stat__value">{{ pad(contagem.producao) }}</strong>
            </div>
          </article>

          <article class="stat">
            <span class="stat__icon stat__icon--green">
              <svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
                <path d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4zM6 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm13.5-9l1.96 2.5H17V9.5h2.5zm-1.5 9c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z" />
              </svg>
            </span>
            <div>
              <p class="stat__label">{{ ETAPAS[2]!.titulo }} / {{ ETAPAS[3]!.titulo }}</p>
              <strong class="stat__value">{{ pad(qtdExpedicaoInstalacao) }}</strong>
            </div>
          </article>
        </section>

        <!-- Tabela -->
        <section class="table-card">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Projeto / Obra</th>
                  <th>Cliente</th>
                  <th>Data Entrada</th>
                  <th>Etapa / Status</th>
                  <th class="right">Valor Total</th>
                  <th class="center">Ações</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="carregando">
                  <td colspan="7" class="vazio">Carregando projetos da API...</td>
                </tr>

                <tr v-else v-for="p in paginaAtual" :key="p.id">
                  <td class="id">{{ p.id }}</td>
                  <td>
                    <strong class="proj__title">{{ p.titulo }}</strong>
                    <span class="proj__desc">{{ p.descricao }}</span>
                  </td>
                  <td>
                    <div class="cliente">
                      <span class="avatar" :style="{ backgroundColor: corAvatar(p.cliente) }">{{ iniciais(p.cliente) }}</span>
                      <span>{{ p.cliente }}</span>
                    </div>
                  </td>
                  <td class="data">{{ formatarData(p.dataEntrada) }}</td>
                  <td>
                    <span :class="['status-badge', `status-${p.statusKey}`]">
                      Etapa {{ p.etapaNumero }} • {{ p.etapaTitulo }}
                    </span>

                    <!-- Mini stepper das 5 etapas -->
                    <div class="mini-stepper" :title="`Etapa ${p.etapaNumero}/5: ${p.etapaTitulo}`">
                      <span
                        v-for="(etapa, idx) in ETAPAS"
                        :key="etapa.codigo"
                        :class="['mini-dot', { done: etapaFeita(idx, p.statusApi), active: etapaAtiva(idx, p.statusApi) }]"
                        :title="`${etapa.numero}. ${etapa.titulo}`"
                      ></span>
                    </div>
                  </td>
                  <td class="valor">{{ moeda.format(p.valor) }}</td>
                  <td>
                    <div class="acoes">
                      <button class="icon-btn" type="button" title="Visualizar e gerenciar etapas" aria-label="Visualizar projeto" @click="visualizar(p)">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                      <button class="icon-btn" type="button" title="Editar projeto" aria-label="Editar projeto" @click="editar(p)">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button
                        class="icon-btn"
                        type="button"
                        :disabled="p.statusApi === 'CONCLUIDO' || p.bloqueado"
                        :title="
                          p.statusApi === 'CONCLUIDO'
                            ? 'Projeto concluído'
                            : p.bloqueado
                              ? 'Bloqueado por ocorrência'
                              : obterEtapaPorCodigo(p.statusApi).botaoConcluir
                        "
                        aria-label="Avançar etapa"
                        @click="atualizarStatus(p)"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="23 4 23 10 17 10" />
                          <polyline points="1 20 1 14 7 14" />
                          <path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15" />
                        </svg>
                      </button>
                      <button
                        class="icon-btn icon-btn--danger"
                        type="button"
                        title="Excluir projeto"
                        aria-label="Excluir projeto"
                        @click="solicitarExclusao(p)"
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>

                <tr v-if="!carregando && !paginaAtual.length">
                  <td colspan="7" class="vazio">Nenhum projeto encontrado com esses filtros.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <footer class="table-footer">
            <span>Mostrando {{ paginaAtual.length }} de {{ filtrados.length }} projetos</span>

            <nav class="pager" aria-label="Paginação">
              <button class="pager__btn" type="button" :disabled="pagina === 1" aria-label="Página anterior" @click="irParaPagina(pagina - 1)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
              </button>
              <button
                v-for="n in paginasVisiveis"
                :key="n"
                class="pager__btn"
                :class="{ active: n === pagina }"
                type="button"
                :aria-current="n === pagina ? 'page' : undefined"
                @click="irParaPagina(n)"
              >
                {{ n }}
              </button>
              <button class="pager__btn" type="button" :disabled="pagina === totalPaginas" aria-label="Próxima página" @click="irParaPagina(pagina + 1)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
              </button>
            </nav>
          </footer>
        </section>
      </main>
    </div>

    <!-- Modal Visualizar / Editar Projeto -->
    <div v-if="modalModo && projetoSelecionado" class="modal-backdrop" @click.self="modalModo = null">
      <div class="modal-box">
        <div class="modal-header">
          <h3>
            {{ modalModo === 'visualizar' ? `Detalhes ${projetoSelecionado.id} — ${projetoSelecionado.cliente}` : `Editar ${projetoSelecionado.id}` }}
          </h3>
          <button type="button" @click="modalModo = null">&times;</button>
        </div>

        <!-- ALERTA: projeto travado por ocorrência -->
        <div v-if="projetoBloqueado" class="block-alert" role="alert">
          <strong>🔒 Projeto travado por ocorrência em aberto</strong>
          <span>Resolva na tela de Ocorrências para liberar as próximas etapas.</span>
        </div>

        <!-- ETAPAS DO PROJETO -->
        <div class="stages-box">
          <div class="stages-top-bar">
            <span class="stages-label">ETAPAS DO PROJETO (SINCRONIZADO COM GESTOR)</span>
            <span class="current-stage-pill">Etapa {{ etapaAtualObj.numero }}: {{ etapaAtualObj.titulo }}</span>
          </div>

          <div class="stepper-track">
            <button
              v-for="(etapa, idx) in ETAPAS"
              :key="etapa.codigo"
              type="button"
              :disabled="etapaDesabilitada(idx)"
              :class="[
                'step-node',
                {
                  done: etapaFeita(idx),
                  active: etapaAtiva(idx),
                  readonly: modalModo !== 'editar' || projetoSelecionado.statusApi === 'CONCLUIDO',
                },
              ]"
              :title="
                modalModo === 'editar' && projetoSelecionado.statusApi !== 'CONCLUIDO'
                  ? `Definir etapa como: ${etapa.titulo}`
                  : etapa.titulo
              "
              @click="selecionarEtapaEdicao(idx)"
            >
              <span class="step-circle">
                <template v-if="etapaFeita(idx)">✓</template>
                <template v-else>{{ etapa.numero }}</template>
              </span>
              <span class="step-title">{{ etapa.titulo }}</span>
            </button>
          </div>

          <!-- Barra de ação: só no modo visualizar -->
          <div v-if="modalModo === 'visualizar'" class="stage-action-bar">
            <div class="stage-info-text">
              <strong>{{ etapaAtualObj.titulo }}:</strong>
              <span>{{ etapaAtualObj.descricaoCurta }}</span>
            </div>

            <div class="stage-controls">
              <input
                v-if="etapaAtualObj.proximaEtapa"
                v-model="observacaoEtapa"
                type="text"
                class="stage-note-input"
                placeholder="Observação rápida para o Gestor (opcional)..."
              />

              <button
                v-if="etapaAtualObj.proximaEtapa"
                type="button"
                class="btn-complete-stage"
                :disabled="salvandoEtapa || projetoBloqueado"
                @click="concluirEtapaAtual"
              >
                <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <span>{{ salvandoEtapa ? 'Salvando...' : projetoBloqueado ? 'Bloqueado por ocorrência' : etapaAtualObj.botaoConcluir }}</span>
              </button>

              <span v-else-if="obraConcluida" class="completed-tag">✓ Obra 100% Concluída</span>
            </div>
          </div>
        </div>

        <div v-if="modalModo === 'visualizar'" class="modal-body">
          <p><strong>Cliente:</strong> {{ projetoSelecionado.cliente }}</p>
          <p><strong>Obra:</strong> {{ projetoSelecionado.titulo }}</p>
          <p><strong>Etapa Atual:</strong> Etapa {{ projetoSelecionado.etapaNumero }} — {{ projetoSelecionado.etapaTitulo }}</p>
          <p><strong>Técnico:</strong> {{ projetoSelecionado.tecnicoNome }}</p>
          <p><strong>Entrega Prevista:</strong> {{ formatarData(projetoSelecionado.prazoEntrega) }}</p>
          <p><strong>Valor Total:</strong> {{ moeda.format(projetoSelecionado.valor) }}</p>

          <div v-if="itensOrcamento.length" class="itens-box">
            <strong>Esquadrias / Itens:</strong>
            <ul>
              <li v-for="item in itensOrcamento" :key="item.id">
                {{ item.quantidade }}x {{ item.descricaoItem }} ({{ item.largura }}x{{ item.altura }}mm - {{ item.tipoAbertura }})
              </li>
            </ul>
          </div>
        </div>

        <form v-else class="modal-body" @submit.prevent="salvarEdicaoProjeto">
          <label v-if="isGestor" class="modal-field">
            <span>Técnico Designado</span>
            <select v-model="formEdicao.tecnicoId" class="select">
              <option value="">Sem técnico</option>
              <option v-for="t in tecnicos" :key="t.id" :value="t.id">{{ t.nome }}</option>
            </select>
          </label>

          <label class="modal-field">
            <span>Prazo Final de Entrega</span>
            <input v-model="formEdicao.prazoFinalEntrega" type="date" class="select" />
          </label>

          <div class="modal-footer">
            <button type="button" class="pager__btn" @click="modalModo = null">Cancelar</button>
            <button type="submit" class="btn-primary" :disabled="salvandoEdicao">
              {{ salvandoEdicao ? 'Salvando...' : 'Salvar Alterações' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Modal Confirmar Exclusão -->
    <div v-if="projetoParaExcluir" class="modal-backdrop" @click.self="!excluindoProjeto && (projetoParaExcluir = null)">
      <div class="modal-box modal-box--sm">
        <div class="modal-header">
          <h3>Excluir Projeto {{ projetoParaExcluir.id }}</h3>
          <button type="button" :disabled="excluindoProjeto" @click="projetoParaExcluir = null">&times;</button>
        </div>

        <p class="delete-msg">
          Tem certeza que deseja excluir o projeto <strong>{{ projetoParaExcluir.titulo }}</strong> ({{ projetoParaExcluir.cliente }})? Essa ação não pode ser desfeita.
        </p>

        <div class="modal-footer">
          <button type="button" class="pager__btn" :disabled="excluindoProjeto" @click="projetoParaExcluir = null">
            Cancelar
          </button>
          <button type="button" class="btn-danger" :disabled="excluindoProjeto" @click="confirmarExclusao">
            {{ excluindoProjeto ? 'Excluindo...' : 'Excluir Projeto' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');

.layout {
  display: flex;
  height: 100vh;
  background: #f8fafc;
  font-family: 'Inter', system-ui, -apple-system, Roboto, sans-serif;
  color: #0f172a;
}

.content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

/* Cabeçalho */
.topbar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 32px;
  background: #ffffff;
  border-bottom: 1px solid #e5e9f0;
}

.topbar h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
}

.topbar__actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.search {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 280px;
  padding: 0 12px;
  height: 36px;
  background: #eef1f6;
  border-radius: 10px;
  color: #64748b;
}

.search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 13px;
  color: #0f172a;
}

.search:focus-within {
  box-shadow: 0 0 0 2px #bfd3ff;
}

.bell {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: none;
  background: transparent;
  color: #475569;
  cursor: pointer;
  border-radius: 10px;
}

.bell:hover {
  background: #eef1f6;
}

.bell__badge {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 15px;
  height: 15px;
  padding: 0 4px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: #ef4444;
  color: #fff;
  font-size: 9px;
  font-weight: 700;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 18px;
  border: none;
  border-radius: 8px;
  background: #2f6bf0;
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-primary:hover {
  background: #2258d6;
}

.btn-danger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 18px;
  border: none;
  border-radius: 8px;
  background: #dc2626;
  color: #fff;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s;
}

.btn-danger:hover:not(:disabled) {
  background: #b91c1c;
}

.btn-danger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* Conteúdo */
.main {
  padding: 24px 32px 32px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  background: #fff;
  border: 1px solid #e5e9f0;
  border-radius: 10px;
}

.tabs button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #334155;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.tabs button:hover:not(.active) {
  background: #f1f5f9;
}

.tabs button.active {
  background: #1e3a8a;
  color: #fff;
  font-weight: 600;
}

.tabs__badge {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}

.tabs__badge--medicao { background: #fef9c3; color: #a16207; }
.tabs__badge--producao { background: #dbeafe; color: #1d4ed8; }
.tabs__badge--liberacao { background: #eef2ff; color: #4f46e5; }
.tabs__badge--instalacao { background: #f3e8ff; color: #7e22ce; }

.tabs button.active .tabs__badge {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.filters {
  display: flex;
  align-items: center;
  gap: 10px;
}

.filters__label {
  font-size: 13px;
  color: #64748b;
}

.select {
  height: 36px;
  padding: 0 12px;
  border: 1px solid #e5e9f0;
  border-radius: 8px;
  background: #fff;
  font: inherit;
  font-size: 13px;
  color: #0f172a;
  cursor: pointer;
}

.icon-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s, opacity 0.15s;
}

.icon-btn:hover:not(:disabled) {
  background: #eef1f6;
  color: #2f6bf0;
}

.icon-btn--danger:hover:not(:disabled) {
  background: #fee2e2;
  color: #dc2626;
}

.icon-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.icon-btn--bordered {
  width: 36px;
  height: 36px;
  border: 1px solid #e5e9f0;
  background: #fff;
}

/* Cards de resumo */
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
}

.stat {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  background: #fff;
  border: 1px solid #e5e9f0;
  border-radius: 14px;
}

.stat__icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  flex-shrink: 0;
}

.stat__icon--blue { background: #eff6ff; color: #2563eb; }
.stat__icon--yellow { background: #fefce8; color: #eab308; }
.stat__icon--indigo { background: #eef2ff; color: #4f46e5; }
.stat__icon--green { background: #ecfdf5; color: #10b981; }

.stat__label {
  margin: 0 0 2px;
  font-size: 13px;
  color: #64748b;
}

.stat__value {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.1;
}

/* Tabela */
.table-card {
  background: #fff;
  border: 1px solid #e5e9f0;
  border-radius: 14px;
  overflow: hidden;
}

.table-wrap {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  min-width: 860px;
}

thead th {
  padding: 16px 20px;
  background: #f8fafc;
  border-bottom: 1px solid #e5e9f0;
  text-align: left;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #64748b;
  white-space: nowrap;
}

th.right, td.valor { text-align: right; }
th.center { text-align: center; }

tbody td {
  padding: 16px 20px;
  border-bottom: 1px solid #eef1f6;
  font-size: 13px;
  vertical-align: middle;
}

tbody tr:hover {
  background: #fafbff;
}

td.id {
  color: #94a3b8;
  font-weight: 500;
  white-space: nowrap;
}

.proj__title {
  display: block;
  font-size: 13px;
  font-weight: 700;
}

.proj__desc {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: #64748b;
}

.cliente {
  display: flex;
  align-items: center;
  gap: 10px;
}

.avatar {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

td.data {
  white-space: nowrap;
  color: #334155;
}

td.valor {
  font-weight: 700;
  white-space: nowrap;
}

/* Badges das 5 etapas */
.status-badge {
  display: inline-block;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.status-medicao { background: #fef9c3; color: #a16207; }
.status-producao { background: #dbeafe; color: #1d4ed8; }
.status-liberacao { background: #eef2ff; color: #4f46e5; }
.status-instalacao { background: #f3e8ff; color: #7e22ce; }
.status-concluido { background: #dcfce7; color: #15803d; }

/* Mini stepper (tabela) */
.mini-stepper {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 7px;
}

.mini-dot {
  width: 18px;
  height: 5px;
  border-radius: 999px;
  background: #e2e8f0;
}

.mini-dot.done { background: #10b981; }
.mini-dot.active { background: #1e3a8a; }

.acoes {
  display: flex;
  justify-content: center;
  gap: 4px;
}

.vazio {
  padding: 40px 20px;
  text-align: center;
  color: #64748b;
}

.table-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px;
  font-size: 13px;
  color: #64748b;
}

.pager {
  display: flex;
  gap: 6px;
}

.pager__btn {
  display: grid;
  place-items: center;
  min-width: 30px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid #e5e9f0;
  border-radius: 6px;
  background: #fff;
  color: #334155;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.pager__btn:hover:not(:disabled):not(.active) {
  background: #f1f5f9;
}

.pager__btn.active {
  background: #2f6bf0;
  border-color: #2f6bf0;
  color: #fff;
  font-weight: 600;
}

.pager__btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* Modal */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: grid;
  place-items: center;
  padding: 16px;
  z-index: 50;
}

.modal-box {
  width: 100%;
  max-width: 780px;
  max-height: 92vh;
  overflow-y: auto;
  background: #fff;
  border-radius: 14px;
  padding: 20px 24px;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.12);
}

.modal-box--sm {
  max-width: 440px;
}

.delete-msg {
  margin: 0 0 18px;
  font-size: 13.5px;
  line-height: 1.5;
  color: #475569;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.modal-header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.modal-header button {
  border: none;
  background: transparent;
  font-size: 22px;
  color: #64748b;
  cursor: pointer;
}

.modal-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 16px;
  font-size: 13px;
}

.modal-body p {
  margin: 0;
}

.itens-box {
  margin-top: 8px;
  padding: 10px 12px;
  background: #f8fafc;
  border-radius: 8px;
}

.itens-box ul {
  margin: 6px 0 0;
  padding-left: 18px;
}

.modal-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-weight: 600;
  color: #334155;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

/* ---------- ETAPAS DO PROJETO ---------- */
.stages-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 16px 18px;
}

.stages-top-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.stages-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #64748b;
}

.current-stage-pill {
  background: #dbeafe;
  color: #1e3a8a;
  font-size: 11px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
}

.stepper-track {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}

.step-node {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 9px 10px;
  cursor: pointer;
  text-align: left;
  font: inherit;
  color: inherit;
  transition: 0.15s;
}

.step-node.readonly {
  cursor: default;
}

.step-node:hover:not(:disabled) {
  border-color: #93c5fd;
}

.step-node.done {
  background: #f0fdf4;
  border-color: #bbf7d0;
}

.step-node.active {
  background: #1e3a8a;
  border-color: #1e3a8a;
  color: #fff;
  box-shadow: 0 4px 10px rgba(30, 58, 138, 0.18);
}

.step-node:disabled:not(.readonly) {
  opacity: 0.5;
  cursor: not-allowed;
}

.step-circle {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #e2e8f0;
  color: #475569;
  font-size: 11px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.step-node.done .step-circle {
  background: #10b981;
  color: #fff;
}

.step-node.active .step-circle {
  background: #fff;
  color: #1e3a8a;
}

.step-title {
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
}

.stage-action-bar {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px dashed #cbd5e1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.stage-info-text {
  font-size: 12px;
  color: #475569;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stage-info-text strong {
  color: #1e293b;
}

.stage-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  flex: 1;
  justify-content: flex-end;
}

.stage-note-input {
  min-width: 220px;
  flex: 1;
  max-width: 320px;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 9px;
  padding: 8px 12px;
  font-size: 12px;
  color: #1e293b;
  outline: none;
}

.stage-note-input:focus {
  border-color: #2563eb;
}

.btn-complete-stage {
  background: #10b981;
  color: #fff;
  border: none;
  border-radius: 9px;
  padding: 9px 16px;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 4px 10px rgba(16, 185, 129, 0.22);
  transition: 0.15s;
}

.btn-complete-stage:hover:not(:disabled) {
  background: #059669;
}

.btn-complete-stage:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.completed-tag {
  background: #dcfce7;
  color: #15803d;
  font-size: 12px;
  font-weight: 700;
  padding: 7px 14px;
  border-radius: 9px;
}

/* Trava por ocorrência */
.block-alert {
  margin-bottom: 14px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 12px;
  padding: 12px 16px;
  font-size: 12px;
  color: #991b1b;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* Responsivo */
@media (max-width: 1100px) {
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stepper-track { grid-template-columns: repeat(2, 1fr); }
}

@media (max-width: 720px) {
  .topbar { padding: 12px 16px; flex-wrap: wrap; }
  .search { width: 100%; }
  .main { padding: 16px; }
  .stats { grid-template-columns: 1fr; }
  .stepper-track { grid-template-columns: 1fr; }
  .table-footer { flex-direction: column; align-items: flex-start; }
}
</style>