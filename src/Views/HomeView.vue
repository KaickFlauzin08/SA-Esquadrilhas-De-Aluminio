<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../Components/Sidebar.vue'
import { getToken, getUsuario } from '../utils/auth'
import UserMenu from '../Components/UserMenu.vue'

type StatusKey = 'medicao' | 'producao' | 'liberacao' | 'instalacao' | 'concluido'
type TabFilter = 'todos' | StatusKey

interface ProjetoApi {
  id: number
  orcamentoId: number
  tecnicoId?: number | null
  dataMedicaoFinal?: string | null
  dataInicioContrato: string
  prazoFinalEntrega?: string | null
  statusProducao: string
}

interface OrcamentoApi {
  id: number
  usuarioId: number
  nomeCliente: string
  telefoneCliente?: string
  emailCliente?: string
  enderecoObra?: string
  dataCriacao: string
  prazoEstimado?: string | null
  valorTotal: number
  status: string
}

interface EtapaChecklist {
  codigo: string
  numero: number
  titulo: string
  descricaoCurta: string
  botaoConcluir: string
  proximaEtapa: string | null
}

interface Order {
  id: string
  rawId: number
  orcamentoId: number
  initials: string
  client: string
  obra: string
  statusKey: StatusKey
  statusApi: string
  etapaNumero: number
  etapaTitulo: string
  cycleText: string
  progress: number
  diasRestantes: number
  prazoEntrega: string
  valor: number
  bloqueado: boolean
  responsible: string
  lastUpdate: string
  notes: string
  dataInicioRaw: string
}

interface CriticalAlert {
  id: string
  days: string
  urgent: boolean
  project: string
  note: string
  dotColor: string
}

interface MonthlyProductivity {
  month: string
  projetado: number
  realizado: number
}

/* ---------- Etapas do Projeto (Mantidas da Home) ---------- */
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

const router = useRouter()
const API_URL =
  import.meta.env.VITE_API_URL ||
  'https://metalicasapi-b4hsf7d3g3czf4fp.chilecentral-01.azurewebsites.net/api'

const usuarioLogado = getUsuario()
const nomeUsuario = computed(() => usuarioLogado?.nome || 'Gestor')

function aoNavegar(menu: string) {
  console.log('Menu selecionado:', menu)
}

/* ---------- Estados Gerais e Filtros ---------- */
const searchQuery = ref<string>('')
const activeTab = ref<TabFilter>('todos')
const currentPage = ref<number>(1)
const pageSize = 6
const showModal = ref<boolean>(false)
const salvandoPedido = ref<boolean>(false)
const carregando = ref<boolean>(false)

// Filtros vindos dos Relatórios
const hoje = new Date()
const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1)
const dateRange = ref<string>(
  `${inicioMes.toLocaleDateString('pt-BR')} - ${hoje.toLocaleDateString('pt-BR')}`
)
const showAdvancedFilters = ref<boolean>(false)
const minProgressFilter = ref<number>(0)
const apenasBloqueados = ref<boolean>(false)
const hoveredBar = ref<MonthlyProductivity | null>(null)

/* ---------- Modal de Etapas / Detalhes do Pedido ---------- */
const pedidoSelecionado = ref<Order | null>(null)
const itensOrcamento = ref<any[]>([])
const salvandoEtapa = ref<boolean>(false)
const observacaoEtapa = ref<string>('')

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

function etapaFeita(idx: number, codigoStatus: string): boolean {
  return idx < indiceEtapa(codigoStatus) || codigoStatus === 'CONCLUIDO'
}

function etapaAtiva(idx: number, codigoStatus: string): boolean {
  return idx === indiceEtapa(codigoStatus) && codigoStatus !== 'CONCLUIDO'
}

const etapaIdx = computed(() =>
  indiceEtapa(pedidoSelecionado.value?.statusApi || 'AGUARDANDO_MEDICAO')
)
const etapaAtualObj = computed<EtapaChecklist>(() => ETAPAS[etapaIdx.value]!)
const obraConcluida = computed(() => pedidoSelecionado.value?.statusApi === 'CONCLUIDO')
const pedidoBloqueado = computed(() => pedidoSelecionado.value?.bloqueado ?? false)

// Campos do modal de novo pedido
const novoPedido = ref({
  nomeCliente: '',
  telefoneCliente: '',
  enderecoObra: '',
  prazoDias: 45,
})

// Abas coerentes com as 5 etapas da Home
const tabs = computed<{ key: TabFilter; label: string; count?: number }[]>(() => [
  { key: 'todos', label: 'Todos', count: totalPedidos.value },
  { key: 'medicao', label: ETAPAS[0]!.titulo, count: qtdMedicao.value },
  { key: 'producao', label: ETAPAS[1]!.titulo, count: qtdProducao.value },
  { key: 'liberacao', label: ETAPAS[2]!.titulo, count: qtdExpedicao.value },
  { key: 'instalacao', label: ETAPAS[3]!.titulo, count: qtdInstalacao.value },
  { key: 'concluido', label: ETAPAS[4]!.titulo, count: qtdConcluido.value },
])

const orders = ref<Order[]>([])
const totalOrcamentos = ref<number>(0)
const itensProduzidosKpi = ref<number>(0)
const embargosKpi = ref<number>(0)
const monthlyData = ref<MonthlyProductivity[]>([])

// KPIs reais vindos da API
const totalPedidos = computed(() => orders.value.length)
const qtdMedicao = computed(() => orders.value.filter((o) => o.statusKey === 'medicao').length)
const qtdProducao = computed(() => orders.value.filter((o) => o.statusKey === 'producao').length)
const qtdExpedicao = computed(() => orders.value.filter((o) => o.statusKey === 'liberacao').length)
const qtdInstalacao = computed(() => orders.value.filter((o) => o.statusKey === 'instalacao').length)
const qtdConcluido = computed(() => orders.value.filter((o) => o.statusKey === 'concluido').length)
const qtdProntoInstalacao = computed(() => qtdExpedicao.value + qtdInstalacao.value)

// Prazos Críticos reais (projetos com >= 80% do ciclo consumido e não concluídos)
const criticalAlerts = computed<CriticalAlert[]>(() => {
  return orders.value
    .filter((o) => o.progress >= 80 && o.statusKey !== 'concluido')
    .sort((a, b) => b.progress - a.progress)
    .slice(0, 4)
    .map((o) => ({
      id: o.id,
      days:
        o.diasRestantes < 0
          ? `${Math.abs(o.diasRestantes)}d atrasado`
          : `${o.cycleText.replace('Dia ', '')} dias`,
      urgent: o.progress >= 90 || o.diasRestantes <= 3,
      project: o.client,
      note: `Etapa ${o.etapaNumero} • ${o.etapaTitulo}`,
      dotColor:
        o.statusKey === 'instalacao'
          ? '#9333EA'
          : o.statusKey === 'liberacao'
            ? '#4F46E5'
            : o.statusKey === 'producao'
              ? '#2563EB'
              : '#EAB308',
    }))
})

function gerarIniciais(nome: string): string {
  return (
    nome
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase())
      .join('') || 'CL'
  )
}

function mapearStatusKey(codigo: string): StatusKey {
  const idx = indiceEtapa(codigo)
  if (idx === 1) return 'producao'
  if (idx === 2) return 'liberacao'
  if (idx === 3) return 'instalacao'
  if (idx === 4) return 'concluido'
  return 'medicao'
}

function calcularCiclo(inicioIso: string, fimIso?: string | null, concluido?: boolean) {
  const inicio = new Date(inicioIso)
  const hojeRef = new Date()
  const fim = fimIso ? new Date(fimIso) : new Date(inicio.getTime() + 45 * 24 * 60 * 60 * 1000)

  const msPorDia = 1000 * 60 * 60 * 24
  const totalDias = Math.max(1, Math.round((fim.getTime() - inicio.getTime()) / msPorDia))
  const diasPassados = Math.max(1, Math.round((hojeRef.getTime() - inicio.getTime()) / msPorDia))
  const diasRestantes = Math.round((fim.getTime() - hojeRef.getTime()) / msPorDia)

  if (concluido) {
    return {
      cycleText: `Finalizado em ${diasPassados}d`,
      progress: 100,
      diasRestantes: 0,
    }
  }

  const progress = Math.min(100, Math.max(4, Math.round((diasPassados / totalDias) * 100)))
  return {
    cycleText: `Dia ${diasPassados}/${totalDias}`,
    progress,
    diasRestantes,
  }
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function formatarData(iso: string) {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

function formatarDataCurta(iso?: string | null): string {
  if (!iso) return 'Recente'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Recente'
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

async function safeFetch(url: string, headers: Record<string, string>) {
  try {
    const res = await fetch(url, { headers })
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

async function carregarTudo() {
  carregando.value = true
  try {
    const token = getToken()
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}

    const [projetos, orcamentos, listaRegistros, listaUsuarios] = await Promise.all([
      safeFetch(`${API_URL}/projeto`, headers) as Promise<ProjetoApi[]>,
      safeFetch(`${API_URL}/orcamento`, headers) as Promise<OrcamentoApi[]>,
      safeFetch(`${API_URL}/registroobra`, headers),
      safeFetch(`${API_URL}/user`, headers),
    ])

    totalOrcamentos.value = orcamentos.length
    embargosKpi.value = listaRegistros.filter((r: any) => !r.resolvido).length

    const mapaOrcamentos = new Map<number, OrcamentoApi>()
    for (const orc of orcamentos) mapaOrcamentos.set(orc.id, orc)

    const mapaUsuarios = new Map<number, string>()
    for (const u of listaUsuarios) mapaUsuarios.set(u.id, u.nome)

    let totalItens = 0
    await Promise.all(
      projetos.map(async (p) => {
        if (!p.orcamentoId) return
        const itens = await safeFetch(`${API_URL}/orcamento/${p.orcamentoId}/itens`, headers)
        totalItens += itens.reduce((acc: number, it: any) => acc + (Number(it.quantidade) || 1), 0)
      })
    )
    itensProduzidosKpi.value = totalItens

    orders.value = projetos
      .map((proj) => {
        const orc = mapaOrcamentos.get(proj.orcamentoId)
        const nomeCliente = orc?.nomeCliente || `Orçamento #${proj.orcamentoId}`
        const etapa = obterEtapaPorCodigo(proj.statusProducao || 'AGUARDANDO_MEDICAO')
        const statusKey = mapearStatusKey(etapa.codigo)
        const ciclo = calcularCiclo(
          proj.dataInicioContrato,
          proj.prazoFinalEntrega || orc?.prazoEstimado,
          statusKey === 'concluido'
        )

        const regsProjeto = listaRegistros
          .filter((r: any) => r.projetoId === proj.id)
          .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))
        const ultimoReg = regsProjeto[0]

        return {
          id: `#ORD-${proj.id}`,
          rawId: proj.id,
          orcamentoId: proj.orcamentoId,
          initials: gerarIniciais(nomeCliente),
          client: nomeCliente,
          obra: orc?.enderecoObra || '',
          statusKey,
          statusApi: etapa.codigo,
          etapaNumero: etapa.numero,
          etapaTitulo: etapa.titulo,
          cycleText: ciclo.cycleText,
          progress: ciclo.progress,
          diasRestantes: ciclo.diasRestantes,
          prazoEntrega: (proj.prazoFinalEntrega || orc?.prazoEstimado || '').slice(0, 10),
          valor: Number(orc?.valorTotal || 0),
          bloqueado: regsProjeto.some((r: any) => !r.resolvido),
          responsible: proj.tecnicoId ? mapaUsuarios.get(proj.tecnicoId) || 'Técnico alocado' : 'Não atribuído',
          lastUpdate: formatarDataCurta(ultimoReg?.dataRegistro || proj.dataMedicaoFinal || proj.dataInicioContrato),
          notes:
            ultimoReg?.descricao ||
            `Projeto na Etapa ${etapa.numero} (${etapa.titulo}) sem ocorrências impeditivas.`,
          dataInicioRaw: proj.dataInicioContrato,
        }
      })
      .sort((a, b) => b.rawId - a.rawId)

    const nomesMeses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
    const mesesSerie: MonthlyProductivity[] = []

    for (let i = 5; i >= 0; i--) {
      const refDate = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1)
      const mesIdx = refDate.getMonth()
      const anoRef = refDate.getFullYear()

      const projMes = projetos.filter((p) => {
        const dt = new Date(p.dataInicioContrato)
        return !Number.isNaN(dt.getTime()) && dt.getMonth() === mesIdx && dt.getFullYear() === anoRef
      })

      const concluidosMes = projMes.filter(
        (p) => (p.statusProducao || '').toUpperCase() === 'CONCLUIDO'
      )

      mesesSerie.push({
        month: nomesMeses[mesIdx]!,
        projetado: projMes.length * 10,
        realizado: concluidosMes.length * 10,
      })
    }

    monthlyData.value = mesesSerie
  } catch (err) {
    console.error('Erro ao carregar dados do dashboard:', err)
  } finally {
    carregando.value = false
  }
}

/* ---------- Gráfico Donut Dinâmico ---------- */
const donutStats = computed(() => {
  const total = orders.value.length || 1
  const circunferencia = 415

  const lenConcluido = Math.round((qtdConcluido.value / total) * circunferencia)
  const lenProducao = Math.round((qtdProducao.value / total) * circunferencia)
  const lenExpedicaoInstalacao = Math.round((qtdProntoInstalacao.value / total) * circunferencia)
  const lenMedicao = Math.max(0, circunferencia - lenConcluido - lenProducao - lenExpedicaoInstalacao)

  return {
    concluido: { len: lenConcluido, offset: 0, count: qtdConcluido.value },
    expedicaoInstalacao: {
      len: lenExpedicaoInstalacao,
      offset: -lenConcluido,
      count: qtdProntoInstalacao.value,
    },
    producao: {
      len: lenProducao,
      offset: -(lenConcluido + lenExpedicaoInstalacao),
      count: qtdProducao.value,
    },
    medicao: {
      len: lenMedicao,
      offset: -(lenConcluido + lenExpedicaoInstalacao + lenProducao),
      count: qtdMedicao.value,
    },
  }
})

const maxChartValue = computed(() => {
  const maior = Math.max(
    40,
    ...monthlyData.value.flatMap((m) => [m.projetado, m.realizado])
  )
  return Math.ceil(maior / 10) * 10
})

const yTicks = computed(() => {
  const step = Math.round(maxChartValue.value / 4)
  return [maxChartValue.value, step * 3, step * 2, step, 0]
})

function barHeight(value: number): number {
  const chartHeight = 190
  return Math.round((value / maxChartValue.value) * chartHeight)
}

function barY(value: number): number {
  const baselineY = 210
  return baselineY - barHeight(value)
}

/* ---------- Abrir Modal de Etapas do Pedido ---------- */
async function abrirEtapasPedido(order: Order) {
  pedidoSelecionado.value = order
  itensOrcamento.value = []
  observacaoEtapa.value = ''

  try {
    const res = await fetch(`${API_URL}/orcamento/${order.orcamentoId}/itens`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
    if (res.ok) {
      itensOrcamento.value = await res.json()
    }
  } catch (err) {
    console.error('Erro ao buscar itens do orçamento:', err)
  }
}

/* ---------- Concluir Etapa Atual ---------- */
async function concluirEtapaAtual() {
  const p = pedidoSelecionado.value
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
    await carregarTudo()
    pedidoSelecionado.value = orders.value.find((x) => x.rawId === p.rawId) ?? null
  } catch (err) {
    console.error('Erro ao concluir etapa:', err)
  } finally {
    salvandoEtapa.value = false
  }
}

const filteredOrders = computed<Order[]>(() => {
  return orders.value.filter((order) => {
    const matchesTab = activeTab.value === 'todos' || order.statusKey === activeTab.value
    const q = searchQuery.value.trim().toLowerCase()
    const matchesQuery =
      !q ||
      order.id.toLowerCase().includes(q) ||
      order.client.toLowerCase().includes(q) ||
      order.obra.toLowerCase().includes(q) ||
      order.etapaTitulo.toLowerCase().includes(q) ||
      order.responsible.toLowerCase().includes(q)
    const matchesProgress = order.progress >= minProgressFilter.value
    const matchesBlocked = !apenasBloqueados.value || order.bloqueado
    return matchesTab && matchesQuery && matchesProgress && matchesBlocked
  })
})

const totalPages = computed(() => Math.max(1, Math.ceil(filteredOrders.value.length / pageSize)))

const paginatedOrders = computed<Order[]>(() => {
  const start = (currentPage.value - 1) * pageSize
  return filteredOrders.value.slice(start, start + pageSize)
})

async function addOrder() {
  if (!novoPedido.value.nomeCliente.trim() || salvandoPedido.value) return

  salvandoPedido.value = true
  try {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
    }

    const prazoEntrega = new Date()
    prazoEntrega.setDate(prazoEntrega.getDate() + (novoPedido.value.prazoDias || 45))

    const resCriar = await fetch(`${API_URL}/orcamento/cadastrar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        usuarioId: usuarioLogado?.id || 1,
        nomeCliente: novoPedido.value.nomeCliente.trim(),
        telefoneCliente: novoPedido.value.telefoneCliente.trim(),
        emailCliente: '',
        enderecoObra: novoPedido.value.enderecoObra.trim(),
        prazoEstimado: prazoEntrega.toISOString(),
        valorTotal: 0,
        status: 'RASCUNHO',
      }),
    })

    if (!resCriar.ok) return

    const criado = await resCriar.json()

    await fetch(`${API_URL}/orcamento/${criado.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        nomeCliente: novoPedido.value.nomeCliente.trim(),
        telefoneCliente: novoPedido.value.telefoneCliente.trim(),
        emailCliente: '',
        enderecoObra: novoPedido.value.enderecoObra.trim(),
        prazoEstimado: prazoEntrega.toISOString(),
        valorTotal: 0,
        status: 'APROVADO',
      }),
    })

    await carregarTudo()

    novoPedido.value = {
      nomeCliente: '',
      telefoneCliente: '',
      enderecoObra: '',
      prazoDias: 45,
    }
    showModal.value = false
  } catch (err) {
    console.error('Erro ao criar pedido:', err)
  } finally {
    salvandoPedido.value = false
  }
}

function exportarPdf() {
  window.print()
}

onMounted(() => {
  carregarTudo()
})
</script>

<template>
  <div class="layout-wrapper">
    <Sidebar @navigate="aoNavegar" />

    <main class="main-area">
      <!-- Top Navbar -->
      <header class="topbar">
        <div class="topbar-inner">
          <div class="topbar-title-group">
            <h1 class="page-title">DASHBOARD</h1>
            <span class="title-badge">CONTROLE GERAL</span>
          </div>

          <div class="search-box">
            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              v-model="searchQuery"
              type="text"
              placeholder="Buscar pedidos, clientes, obras, etapas ou técnicos..."
              @input="currentPage = 1"
            />
          </div>

          <div class="topbar-actions">
            <button
              type="button"
              :class="['btn-outline', { active: showAdvancedFilters }]"
              @click="showAdvancedFilters = !showAdvancedFilters"
            >
              <svg width="14" height="14" fill="currentColor" viewBox="0 0 24 24">
                <path d="M3 4h18l-7 8.5V19l-4 2v-8.5L3 4z" />
              </svg>
              <span>Filtros</span>
            </button>

            <button type="button" class="btn-primary" @click="exportarPdf">
              <svg width="15" height="15" fill="currentColor" viewBox="0 0 24 24">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 9v4h2l-3 3-3-3h2v-4h2zm1-3V3.5L18.5 8H14z" />
              </svg>
              <span>Exportar PDF</span>
            </button>

            <button
              type="button"
              class="icon-btn"
              aria-label="Atualizar dados"
              @click="carregarTudo"
              title="Atualizar dados"
            >
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              <span v-if="criticalAlerts.length > 0 || embargosKpi > 0" class="notif-dot"></span>
            </button>

            <div class="divider"></div>

            <UserMenu />
          </div>
        </div>
      </header>

      <!-- Conteúdo Unificado -->
      <div class="dashboard-container">
        <!-- Painel Expansível de Filtros Avançados -->
        <transition name="fade-slide">
          <section v-if="showAdvancedFilters" class="card advanced-panel">
            <div class="advanced-left">
              <div class="date-input-box">
                <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <input v-model="dateRange" type="text" aria-label="Período" />
              </div>

              <div class="advanced-field">
                <label>Progresso mínimo: <strong>{{ minProgressFilter }}%</strong></label>
                <input v-model.number="minProgressFilter" type="range" min="0" max="100" step="5" @input="currentPage = 1" />
              </div>

              <label class="checkbox-inline">
                <input v-model="apenasBloqueados" type="checkbox" @change="currentPage = 1" />
                <span>Somente bloqueados ({{ embargosKpi }})</span>
              </label>
            </div>

            <button
              type="button"
              class="reset-filter-btn"
              @click="
                minProgressFilter = 0;
                apenasBloqueados = false;
                activeTab = 'todos';
                searchQuery = '';
                currentPage = 1;
              "
            >
              Limpar filtros
            </button>
          </section>
        </transition>

        <!-- Linha 1: Cards de KPI -->
        <section class="kpi-grid">
          <div class="card kpi-card">
            <div class="kpi-top">
              <div class="kpi-icon blue">
                <svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zm10 0c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2zM7.17 14.75l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49A1.003 1.003 0 0020 4H5.21l-.94-2H1v2h2l3.6 7.59-1.35 2.44C4.52 15.37 5.48 17 7 17h12v-2H7.42c-.14 0-.25-.11-.25-.25z" />
                </svg>
              </div>
              <span class="pill green">{{ totalOrcamentos }} orçamentos</span>
            </div>
            <p class="kpi-label">Total de Pedidos</p>
            <p class="kpi-value">{{ totalPedidos }}</p>
          </div>

          <div class="card kpi-card">
            <div class="kpi-top">
              <div class="kpi-icon yellow">
                <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M4 5v14a1 1 0 001 1h14M8 20v-3m4 3v-2m4 2v-3M4 9h3m-3 4h2m-2 4h3" />
                </svg>
              </div>
              <span class="pill neutral">Etapa {{ ETAPAS[0]!.numero }}</span>
            </div>
            <p class="kpi-label">{{ ETAPAS[0]!.titulo }}</p>
            <p class="kpi-value">{{ qtdMedicao }}</p>
          </div>

          <div class="card kpi-card">
            <div class="kpi-top">
              <div class="kpi-icon indigo">
                <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <span class="pill neutral">Etapa {{ ETAPAS[1]!.numero }}</span>
            </div>
            <p class="kpi-label">{{ ETAPAS[1]!.titulo }}</p>
            <p class="kpi-value">{{ qtdProducao }}</p>
          </div>

          <div class="card kpi-card">
            <div class="kpi-top">
              <div class="kpi-icon emerald">
                <svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20 8h-3V4H3c-1.1 0-2 .9-2 2v11h2c0 1.66 1.34 3 3 3s3-1.34 3-3h6c0 1.66 1.34 3 3 3s3-1.34 3-3h2v-5l-3-4zM6 18.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm13.5-9l1.96 2.5H17V9.5h2.5zm-1.5 9c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z" />
                </svg>
              </div>
              <span class="pill green-strong">Etapas 3 e 4</span>
            </div>
            <p class="kpi-label">{{ ETAPAS[2]!.titulo }} / {{ ETAPAS[3]!.titulo }}</p>
            <p class="kpi-value">{{ qtdProntoInstalacao }}</p>
          </div>

          <div class="card kpi-card">
            <div class="kpi-top">
              <div class="kpi-icon amber">
                <svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" />
                </svg>
              </div>
              <span class="pill red">{{ embargosKpi }} pend.</span>
            </div>
            <p class="kpi-label">Embargos Ativos</p>
            <p class="kpi-value">{{ embargosKpi }}</p>
          </div>
        </section>

        <!-- Linha 2: Tabela Gestão de Pedidos + Painel Prazos Críticos -->
        <section class="middle-grid">
          <div class="card table-card">
            <div class="table-header">
              <div>
                <h2 class="section-title">Gestão de Pedidos & Etapas</h2>
                <p class="section-subtitle">Acompanhamento operacional das 5 etapas do projeto</p>
              </div>

              <div class="tabs-scroll">
                <div class="tabs-group">
                  <button
                    v-for="tab in tabs"
                    :key="tab.key"
                    type="button"
                    @click="activeTab = tab.key; currentPage = 1"
                    :class="['tab-btn', { active: activeTab === tab.key }]"
                  >
                    <span>{{ tab.label }}</span>
                    <span v-if="tab.count !== undefined" class="tab-count">{{ tab.count }}</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="table-scroll">
              <table class="orders-table">
                <thead>
                  <tr>
                    <th>ID Pedido</th>
                    <th>Cliente / Obra</th>
                    <th>Etapa / Status</th>
                    <th>Responsável</th>
                    <th>Prazo (Ciclo)</th>
                    <th class="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="carregando">
                    <td colspan="6" class="empty-row">Carregando projetos da API...</td>
                  </tr>
                  <tr v-else v-for="order in paginatedOrders" :key="order.id">
                    <td class="order-id">{{ order.id }}</td>
                    <td>
                      <div class="client-cell">
                        <span class="client-avatar">{{ order.initials }}</span>
                        <div>
                          <span class="client-name">{{ order.client }}</span>
                          <small v-if="order.obra" class="client-obra">{{ order.obra }}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div class="status-cell-wrap">
                        <span :class="['status-badge', `status-${order.statusKey}`]">
                          Etapa {{ order.etapaNumero }} • {{ order.etapaTitulo }}
                        </span>
                        <span v-if="order.bloqueado" class="blocked-pill" title="Ocorrência em aberto">
                          🔒 Bloqueado
                        </span>
                      </div>

                      <!-- Mini stepper das 5 etapas -->
                      <div
                        class="mini-stepper"
                        :title="`Etapa ${order.etapaNumero}/5: ${order.etapaTitulo}`"
                      >
                        <span
                          v-for="(etapa, idx) in ETAPAS"
                          :key="etapa.codigo"
                          :class="[
                            'mini-dot',
                            {
                              done: etapaFeita(idx, order.statusApi),
                              active: etapaAtiva(idx, order.statusApi),
                            },
                          ]"
                          :title="`${etapa.numero}. ${etapa.titulo}`"
                        ></span>
                      </div>
                    </td>
                    <td class="resp-cell">
                      <span class="resp-name">{{ order.responsible }}</span>
                      <small class="resp-date">{{ order.lastUpdate }}</small>
                    </td>
                    <td class="progress-cell">
                      <div class="progress-info">
                        <span>{{ order.cycleText }}</span>
                        <strong>{{ order.progress }}%</strong>
                      </div>
                      <div class="progress-track">
                        <div
                          :class="['progress-fill', `bar-${order.statusKey}`]"
                          :style="{ width: `${order.progress}%` }"
                        ></div>
                      </div>
                    </td>
                    <td class="text-right">
                      <button
                        type="button"
                        class="details-btn"
                        title="Gerenciar etapas do projeto"
                        @click="abrirEtapasPedido(order)"
                      >
                        Etapas
                      </button>
                    </td>
                  </tr>
                  <tr v-if="!carregando && paginatedOrders.length === 0">
                    <td colspan="6" class="empty-row">
                      Nenhum pedido encontrado para o filtro selecionado.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="table-footer">
              <span>Mostrando {{ paginatedOrders.length }} de {{ filteredOrders.length }} pedidos</span>
              <div class="pagination">
                <button type="button" @click="currentPage = Math.max(1, currentPage - 1)">&lsaquo;</button>
                <button
                  v-for="page in totalPages"
                  :key="page"
                  type="button"
                  :class="{ active: currentPage === page }"
                  @click="currentPage = page"
                >
                  {{ page }}
                </button>
                <button type="button" @click="currentPage = Math.min(totalPages, currentPage + 1)">&rsaquo;</button>
              </div>
            </div>
          </div>

          <!-- Prazos Críticos -->
          <aside class="card alerts-card">
            <div class="alerts-header">
              <div class="alert-icon">
                <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" />
                </svg>
              </div>
              <div>
                <h3>Prazos Críticos</h3>
                <p class="alerts-subtitle">Ciclos acima de 80%</p>
              </div>
            </div>

            <div class="alerts-body">
              <p v-if="criticalAlerts.length === 0" class="empty-alerts">
                Nenhum projeto próximo do vencimento.
              </p>

              <div v-for="alert in criticalAlerts" :key="alert.id" class="alert-item">
                <div class="alert-top">
                  <span class="alert-id">{{ alert.id }}</span>
                  <span :class="['alert-days', alert.urgent ? 'urgent' : 'warning']">
                    {{ alert.days }}
                  </span>
                </div>
                <p class="alert-project">{{ alert.project }}</p>
                <div class="alert-note">
                  <span class="dot" :style="{ backgroundColor: alert.dotColor }"></span>
                  <span>{{ alert.note }}</span>
                </div>
              </div>

              <button type="button" class="alerts-all-btn" @click="router.push('/projetos')">
                Ver todos os projetos ({{ totalPedidos }})
              </button>
            </div>
          </aside>
        </section>

        <!-- Linha 3: Gráficos Analíticos -->
        <section class="charts-grid">
          <!-- Gráfico de Barras: Produtividade Mensal -->
          <div class="card chart-card">
            <div class="chart-header">
              <h2 class="section-title">Produtividade Mensal (Índice de Projetos)</h2>

              <div class="bar-legend">
                <span class="legend-item">
                  <i class="legend-box navy"></i>
                  Projetado
                </span>
                <span class="legend-item">
                  <i class="legend-box sky"></i>
                  Realizado
                </span>
              </div>
            </div>

            <div class="bar-chart-wrapper">
              <div v-if="hoveredBar" class="chart-tooltip">
                <strong>{{ hoveredBar.month }}</strong>: Projetado {{ hoveredBar.projetado }} | Realizado {{ hoveredBar.realizado }}
              </div>

              <svg viewBox="0 0 640 245" class="bar-svg" role="img" aria-label="Gráfico de Produtividade Mensal">
                <g v-for="tick in yTicks" :key="tick">
                  <text
                    x="34"
                    :y="barY(tick) + 4"
                    text-anchor="end"
                    fill="#94A3B8"
                    font-size="11"
                    font-family="sans-serif"
                  >
                    {{ tick }}
                  </text>
                  <line
                    x1="46"
                    :y1="barY(tick)"
                    x2="620"
                    :y2="barY(tick)"
                    :stroke="tick === 0 ? '#CBD5E1' : '#F1F5F9'"
                    stroke-width="1"
                  />
                </g>

                <g
                  v-for="(item, index) in monthlyData"
                  :key="item.month"
                  :transform="`translate(${66 + index * 92}, 0)`"
                  class="bar-group"
                  @mouseenter="hoveredBar = item"
                  @mouseleave="hoveredBar = null"
                >
                  <rect
                    x="0"
                    :y="barY(item.projetado)"
                    width="34"
                    :height="Math.max(4, barHeight(item.projetado))"
                    rx="4"
                    fill="#1E3A8A"
                  />
                  <rect
                    x="36"
                    :y="barY(item.realizado)"
                    width="34"
                    :height="Math.max(4, barHeight(item.realizado))"
                    rx="4"
                    fill="#8CC5FC"
                  />
                  <text
                    x="35"
                    y="232"
                    text-anchor="middle"
                    fill="#64748B"
                    font-size="11"
                    font-family="sans-serif"
                  >
                    {{ item.month }}
                  </text>
                </g>
              </svg>
            </div>
          </div>

          <!-- Gráfico Donut: Distribuição por Etapas -->
          <div class="card chart-card donut-card">
            <div class="chart-header">
              <h2 class="section-title">Distribuição por Etapas</h2>
              <span class="donut-total-badge">{{ totalPedidos }} total</span>
            </div>

            <div class="donut-body">
              <div class="donut-svg-wrap">
                <svg viewBox="0 0 200 200" class="donut-svg" role="img" aria-label="Distribuição por Etapas">
                  <circle
                    cx="100"
                    cy="100"
                    r="66"
                    fill="none"
                    stroke="#F1F5F9"
                    stroke-width="26"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="66"
                    fill="none"
                    stroke="#10B981"
                    stroke-width="26"
                    :stroke-dasharray="`${donutStats.concluido.len} 415`"
                    :stroke-dashoffset="donutStats.concluido.offset"
                    transform="rotate(-90 100 100)"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="66"
                    fill="none"
                    stroke="#9333EA"
                    stroke-width="26"
                    :stroke-dasharray="`${donutStats.expedicaoInstalacao.len} 415`"
                    :stroke-dashoffset="donutStats.expedicaoInstalacao.offset"
                    transform="rotate(-90 100 100)"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="66"
                    fill="none"
                    stroke="#2563EB"
                    stroke-width="26"
                    :stroke-dasharray="`${donutStats.producao.len} 415`"
                    :stroke-dashoffset="donutStats.producao.offset"
                    transform="rotate(-90 100 100)"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="66"
                    fill="none"
                    stroke="#EAB308"
                    stroke-width="26"
                    :stroke-dasharray="`${donutStats.medicao.len} 415`"
                    :stroke-dashoffset="donutStats.medicao.offset"
                    transform="rotate(-90 100 100)"
                  />
                </svg>
                <div class="donut-center-label">
                  <strong>{{ totalPedidos }}</strong>
                  <span>obras</span>
                </div>
              </div>

              <div class="donut-legend">
                <div class="legend-row">
                  <span class="legend-item">
                    <i class="legend-box yellow"></i>
                    Medição ({{ donutStats.medicao.count }})
                  </span>
                  <span class="legend-item">
                    <i class="legend-box blue"></i>
                    Produção ({{ donutStats.producao.count }})
                  </span>
                </div>
                <div class="legend-row">
                  <span class="legend-item">
                    <i class="legend-box purple"></i>
                    Exp./Inst. ({{ donutStats.expedicaoInstalacao.count }})
                  </span>
                  <span class="legend-item">
                    <i class="legend-box green"></i>
                    Concluído ({{ donutStats.concluido.count }})
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Linha 4: CTA Novo Pedido + Estoque de Alumínio + NPS Clientes -->
        <section class="bottom-grid">
          <div class="cta-card">
            <div class="cta-watermark">
              <svg width="44" height="44" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="3">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 5v14m-7-7h14" />
              </svg>
            </div>
            <div>
              <h3>Novo Pedido?</h3>
              <p>Inicie o fluxo de medição técnica em um clique.</p>
            </div>
            <button type="button" class="cta-btn" @click="showModal = true">
              Cadastrar Projeto
            </button>
          </div>

          <div class="card info-card">
            <div class="info-icon">
              <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                <path stroke-linecap="round" stroke-linejoin="round" d="M3 10l9-6 9 6v9a1 1 0 01-1 1h-3v-6H7v6H4a1 1 0 01-1-1v-9z" />
                <path stroke-linecap="round" stroke-linejoin="round" d="M9 16h6" />
              </svg>
            </div>
            <div class="info-content">
              <h3>Estoque de Alumínio</h3>
              <p>Atualizado há 20 min • {{ itensProduzidosKpi }} itens alocados</p>
              <div class="stock-track">
                <div class="stock-fill" style="width: 68%"></div>
              </div>
            </div>
          </div>

          <div class="card info-card">
            <div class="info-icon">
              <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8">
                <path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <div class="info-content">
              <h3>NPS Clientes</h3>
              <p>Média Mensal</p>
              <div class="nps-row">
                <div class="stars">
                  <svg v-for="star in 5" :key="star" width="16" height="16" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                  </svg>
                </div>
                <strong>4.9</strong>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- Modal Etapas do Projeto -->
      <div v-if="pedidoSelecionado" class="modal-backdrop" @click.self="pedidoSelecionado = null">
        <div class="modal-box modal-box--wide">
          <div class="modal-header">
            <h3>Detalhes {{ pedidoSelecionado.id }} — {{ pedidoSelecionado.client }}</h3>
            <button type="button" @click="pedidoSelecionado = null">&times;</button>
          </div>

          <div v-if="pedidoBloqueado" class="block-alert" role="alert">
            <strong>🔒 Projeto travado por ocorrência em aberto</strong>
            <span>Resolva na tela de Ocorrências para liberar as próximas etapas.</span>
          </div>

          <div class="stages-box">
            <div class="stages-top-bar">
              <span class="stages-label">ETAPAS DO PROJETO (SINCRONIZADO COM GESTOR)</span>
              <span class="current-stage-pill">Etapa {{ etapaAtualObj.numero }}: {{ etapaAtualObj.titulo }}</span>
            </div>

            <div class="stepper-track">
              <div
                v-for="(etapa, idx) in ETAPAS"
                :key="etapa.codigo"
                :class="[
                  'step-node',
                  { done: etapaFeita(idx, pedidoSelecionado.statusApi), active: etapaAtiva(idx, pedidoSelecionado.statusApi) },
                ]"
              >
                <span class="step-circle">
                  <template v-if="etapaFeita(idx, pedidoSelecionado.statusApi)">✓</template>
                  <template v-else>{{ etapa.numero }}</template>
                </span>
                <span class="step-title">{{ etapa.titulo }}</span>
              </div>
            </div>

            <div class="stage-action-bar">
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
                  :disabled="salvandoEtapa || pedidoBloqueado"
                  @click="concluirEtapaAtual"
                >
                  <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span>
                    {{
                      salvandoEtapa
                        ? 'Salvando...'
                        : pedidoBloqueado
                          ? 'Bloqueado por ocorrência'
                          : etapaAtualObj.botaoConcluir
                    }}
                  </span>
                </button>

                <span v-else-if="obraConcluida" class="completed-tag">✓ Obra 100% Concluída</span>
              </div>
            </div>
          </div>

          <div class="modal-details">
            <div class="details-grid">
              <p><strong>Cliente:</strong> {{ pedidoSelecionado.client }}</p>
              <p><strong>Obra:</strong> {{ pedidoSelecionado.obra || 'Não informada' }}</p>
              <p><strong>Responsável:</strong> {{ pedidoSelecionado.responsible }}</p>
              <p><strong>Etapa Atual:</strong> Etapa {{ pedidoSelecionado.etapaNumero }} — {{ pedidoSelecionado.etapaTitulo }}</p>
              <p><strong>Entrega Prevista:</strong> {{ formatarData(pedidoSelecionado.prazoEntrega) }}</p>
              <p><strong>Valor Total:</strong> {{ moeda.format(pedidoSelecionado.valor) }}</p>
            </div>
            <p class="last-note"><strong>Último Registro:</strong> {{ pedidoSelecionado.notes }}</p>

            <div v-if="itensOrcamento.length" class="itens-box">
              <strong>Esquadrias / Itens:</strong>
              <ul>
                <li v-for="item in itensOrcamento" :key="item.id">
                  {{ item.quantidade }}x {{ item.descricaoItem }} ({{ item.largura }}x{{ item.altura }}mm - {{ item.tipoAbertura }})
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <!-- Modal Rápido: Cadastrar Projeto -->
      <div v-if="showModal" class="modal-backdrop" @click.self="showModal = false">
        <div class="modal-box">
          <div class="modal-header">
            <h3>Novo Pedido de Medição</h3>
            <button type="button" @click="showModal = false">&times;</button>
          </div>
          <form @submit.prevent="addOrder">
            <div class="modal-fields">
              <div>
                <label>Nome do Cliente *</label>
                <input v-model="novoPedido.nomeCliente" type="text" required placeholder="Ex.: Marina Lins" />
              </div>
              <div>
                <label>Telefone</label>
                <input v-model="novoPedido.telefoneCliente" type="text" placeholder="(11) 99999-9999" />
              </div>
              <div>
                <label>Endereço da Obra</label>
                <input v-model="novoPedido.enderecoObra" type="text" placeholder="Rua / Condomínio" />
              </div>
              <div>
                <label>Prazo Estimado (dias)</label>
                <input v-model.number="novoPedido.prazoDias" type="number" min="1" max="365" />
              </div>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-cancel" @click="showModal = false">Cancelar</button>
              <button type="submit" class="btn-submit" :disabled="salvandoPedido">
                {{ salvandoPedido ? 'Criando...' : 'Criar Pedido' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
* {
  box-sizing: border-box;
}

.layout-wrapper {
  display: flex;
  min-height: 100vh;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  color: #1E293B;
}

.main-area {
  flex: 1;
  min-width: 0;
  background-color: #F8FAFC;
  display: flex;
  flex-direction: column;
}

/* Topbar */
.topbar {
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid #F1F5F9;
  padding: 14px 24px;
  position: sticky;
  top: 0;
  z-index: 20;
}

.topbar-inner {
  max-width: 1440px;
  margin: 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.topbar-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.page-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: #1E293B;
}

.title-badge {
  background: #DBEAFE;
  color: #1D4ED8;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  padding: 4px 9px;
  border-radius: 999px;
}

.search-box {
  position: relative;
  flex: 1;
  min-width: 220px;
  max-width: 360px;
  display: flex;
  align-items: center;
}

.search-box svg {
  position: absolute;
  left: 14px;
  color: #9CA3AF;
  pointer-events: none;
}

.search-box input {
  width: 100%;
  background: #F1F5F9;
  border: 1px solid transparent;
  border-radius: 12px;
  padding: 9px 14px 9px 38px;
  font-size: 13px;
  color: #334155;
  outline: none;
  transition: 0.2s;
}

.search-box input:focus {
  background: #FFFFFF;
  border-color: #93C5FD;
  box-shadow: 0 0 0 3px #DBEAFE;
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.btn-outline {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 13px;
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
  color: #1E293B;
  cursor: pointer;
  transition: 0.15s;
}

.btn-outline:hover,
.btn-outline.active {
  background: #F1F5F9;
  border-color: #CBD5E1;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 14px;
  background: #1E3A8A;
  border: none;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  transition: 0.15s;
}

.btn-primary:hover {
  background: #1E40AF;
}

.icon-btn {
  position: relative;
  background: transparent;
  border: none;
  color: #475569;
  padding: 8px;
  border-radius: 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-btn:hover {
  background: #F1F5F9;
}

.notif-dot {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #EF4444;
  border: 2px solid #FFFFFF;
}

.divider {
  width: 1px;
  height: 28px;
  background: #E2E8F0;
}

/* Container Geral */
.dashboard-container {
  max-width: 1440px;
  width: 100%;
  margin: 0 auto;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.card {
  background: #FFFFFF;
  border-radius: 16px;
  border: 1px solid #F1F5F9;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.03);
}

/* Painel Avançado */
.advanced-panel {
  padding: 14px 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.advanced-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px;
}

.date-input-box {
  display: flex;
  align-items: center;
  background: #F8FAFC;
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  padding: 0 12px;
  height: 36px;
  min-width: 210px;
}

.date-input-box svg {
  color: #94A3B8;
  margin-right: 8px;
}

.date-input-box input {
  border: none;
  outline: none;
  background: transparent;
  font-size: 12px;
  color: #475569;
  width: 100%;
}

.advanced-field {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: #475569;
}

.advanced-field input[type='range'] {
  accent-color: #1E3A8A;
}

.checkbox-inline {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 600;
  color: #334155;
  cursor: pointer;
}

.reset-filter-btn {
  background: #F1F5F9;
  border: none;
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  cursor: pointer;
}

.reset-filter-btn:hover {
  background: #E2E8F0;
}

/* KPI Grid (5 cards responsivos) */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 16px;
}

.kpi-card {
  padding: 18px;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}

.kpi-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.05);
}

.kpi-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.kpi-icon {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.kpi-icon.blue { background: #EFF6FF; color: #2563EB; }
.kpi-icon.yellow { background: #FEFCE8; color: #EAB308; }
.kpi-icon.indigo { background: #EEF2FF; color: #4F46E5; }
.kpi-icon.emerald { background: #ECFDF5; color: #10B981; }
.kpi-icon.amber { background: #FEF3C7; color: #F59E0B; }

.pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.pill.green { background: #ECFDF5; color: #10B981; }
.pill.green-strong { background: #DCFCE7; color: #16A34A; }
.pill.neutral { background: #F1F5F9; color: #64748B; }
.pill.red { background: #FEF2F2; color: #EF4444; }
.pill.blue { background: #EFF6FF; color: #2563EB; }

.kpi-label {
  margin: 0;
  font-size: 12px;
  font-weight: 500;
  color: #64748B;
}

.kpi-value {
  margin: 4px 0 0;
  font-size: 24px;
  font-weight: 700;
  color: #1E293B;
}

/* Middle Grid (Tabela + Painel Prazos Críticos) */
.middle-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 310px;
  gap: 24px;
  align-items: start;
}

.table-card {
  overflow: hidden;
  min-width: 0;
}

.table-header {
  padding: 22px 24px 16px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.section-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: #1E293B;
}

.section-subtitle {
  margin: 3px 0 0;
  font-size: 12px;
  color: #64748B;
}

.tabs-scroll {
  max-width: 100%;
  overflow-x: auto;
  padding-bottom: 2px;
}

.tabs-group {
  display: inline-flex;
  background: #F8FAFC;
  padding: 4px;
  border-radius: 12px;
  border: 1px solid #F1F5F9;
  gap: 2px;
  white-space: nowrap;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: none;
  padding: 6px 11px;
  font-size: 12px;
  font-weight: 500;
  color: #64748B;
  border-radius: 8px;
  cursor: pointer;
  transition: 0.15s;
}

.tab-btn:hover {
  color: #1E293B;
}

.tab-btn.active {
  background: #FFFFFF;
  color: #1E3A8A;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}

.tab-count {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: #E2E8F0;
  color: #475569;
}

.tab-btn.active .tab-count {
  background: #DBEAFE;
  color: #1E3A8A;
}

.table-scroll {
  overflow-x: auto;
}

.orders-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}

.orders-table th {
  padding: 13px 18px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94A3B8;
  border-bottom: 1px solid #F1F5F9;
  white-space: nowrap;
}

.orders-table td {
  padding: 14px 18px;
  font-size: 13px;
  border-bottom: 1px solid #F1F5F9;
  white-space: nowrap;
}

.orders-table tbody tr:hover {
  background: #F8FAFC;
}

.order-id {
  font-weight: 700;
  color: #1E293B;
}

.client-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.client-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #EFF6FF;
  color: #1E3A8A;
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.client-name {
  display: block;
  font-weight: 600;
  color: #334155;
}

.client-obra {
  display: block;
  font-size: 11px;
  color: #94A3B8;
  max-width: 210px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-cell-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.status-badge {
  display: inline-block;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.status-medicao { background: #FEF9C3; color: #A16207; }
.status-producao { background: #DBEAFE; color: #1D4ED8; }
.status-instalacao { background: #F3E8FF; color: #7E22CE; }
.status-concluido { background: #DCFCE7; color: #15803D; }
.status-liberacao { background: #EEF2FF; color: #4F46E5; }

.blocked-pill {
  background: #FEE2E2;
  color: #DC2626;
  font-size: 10px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
}

.resp-cell {
  display: flex;
  flex-direction: column;
}

.resp-name {
  font-size: 12.5px;
  font-weight: 500;
  color: #334155;
}

.resp-date {
  font-size: 11px;
  color: #94A3B8;
}

/* Mini stepper */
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

.progress-cell {
  min-width: 165px;
}

.progress-info {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #64748B;
  margin-bottom: 6px;
}

.progress-info strong {
  color: #475569;
}

.progress-track {
  width: 100%;
  height: 6px;
  background: #F1F5F9;
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.3s ease;
}

.bar-medicao { background: #EAB308; }
.bar-producao { background: #2563EB; }
.bar-instalacao { background: #9333EA; }
.bar-concluido { background: #16A34A; }
.bar-liberacao { background: #4F46E5; }

.text-right {
  text-align: right;
}

.details-btn {
  background: #EFF6FF;
  border: 1px solid #DBEAFE;
  color: #1E3A8A;
  font-size: 11.5px;
  font-weight: 700;
  padding: 5px 11px;
  border-radius: 8px;
  cursor: pointer;
  transition: 0.15s;
}

.details-btn:hover {
  background: #1E3A8A;
  color: #FFFFFF;
}

.empty-row {
  text-align: center;
  padding: 32px;
  color: #64748B;
}

.table-footer {
  padding: 14px 24px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  color: #64748B;
}

.pagination {
  display: inline-flex;
  gap: 6px;
}

.pagination button {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: #64748B;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.pagination button:hover {
  background: #F1F5F9;
}

.pagination button.active {
  border-color: #CBD5E1;
  background: #FFFFFF;
  color: #1E293B;
}

/* Prazos Críticos */
.alerts-card {
  overflow: hidden;
  min-width: 0;
}

.alerts-header {
  background: #FEF2F2;
  padding: 16px 20px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid #FEE2E2;
}

.alert-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #FEE2E2;
  color: #EF4444;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.alerts-header h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #1E293B;
}

.alerts-subtitle {
  margin: 2px 0 0;
  font-size: 11px;
  color: #B91C1C;
}

.alerts-body {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.empty-alerts {
  margin: 0;
  font-size: 12px;
  color: #64748B;
  text-align: center;
  padding: 16px 0;
}

.alert-item {
  background: #F8FAFC;
  border: 1px solid #F1F5F9;
  border-radius: 12px;
  padding: 14px;
}

.alert-top {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  margin-bottom: 4px;
}

.alert-id {
  color: #94A3B8;
  font-weight: 600;
}

.alert-days {
  font-weight: 700;
}

.alert-days.urgent { color: #EF4444; }
.alert-days.warning { color: #F59E0B; }

.alert-project {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: #1E293B;
}

.alert-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font-size: 12px;
  color: #64748B;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.alerts-all-btn {
  width: 100%;
  padding: 10px;
  margin-top: 4px;
  border-radius: 12px;
  border: 1px dashed #CBD5E1;
  background: transparent;
  color: #1E3A8A;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: 0.15s;
}

.alerts-all-btn:hover {
  background: #EFF6FF;
  border-color: #93C5FD;
}

/* Charts Grid */
.charts-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.85fr) minmax(0, 1fr);
  gap: 24px;
}

.chart-card {
  padding: 24px;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.chart-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.bar-legend {
  display: flex;
  align-items: center;
  gap: 16px;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  font-weight: 500;
  color: #64748B;
}

.legend-box {
  display: inline-block;
  width: 11px;
  height: 11px;
  border-radius: 3px;
  flex-shrink: 0;
}

.legend-box.navy { background: #1E3A8A; }
.legend-box.sky { background: #8CC5FC; }
.legend-box.yellow { background: #EAB308; }
.legend-box.blue { background: #2563EB; }
.legend-box.purple { background: #9333EA; }
.legend-box.green { background: #10B981; }

.bar-chart-wrapper {
  position: relative;
  width: 100%;
  flex: 1;
  display: flex;
  align-items: center;
}

.chart-tooltip {
  position: absolute;
  top: 0;
  right: 8px;
  background: #1E293B;
  color: #FFFFFF;
  font-size: 11px;
  padding: 5px 10px;
  border-radius: 8px;
  pointer-events: none;
}

.bar-svg {
  width: 100%;
  height: auto;
  display: block;
}

.bar-group {
  cursor: pointer;
}

.bar-group:hover rect {
  opacity: 0.88;
}

.donut-total-badge {
  background: #F1F5F9;
  color: #475569;
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
}

.donut-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
}

.donut-svg-wrap {
  position: relative;
  width: 190px;
  height: 190px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.donut-svg {
  width: 100%;
  height: 100%;
}

.donut-center-label {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.donut-center-label strong {
  font-size: 24px;
  font-weight: 800;
  color: #1E293B;
  line-height: 1;
}

.donut-center-label span {
  font-size: 11px;
  color: #64748B;
  margin-top: 3px;
}

.donut-legend {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 260px;
}

.legend-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

/* Bottom Grid */
.bottom-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}

.cta-card {
  position: relative;
  overflow: hidden;
  background: linear-gradient(135deg, #1E3A8A 0%, #1D4ED8 100%);
  color: #FFFFFF;
  border-radius: 16px;
  padding: 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 140px;
  box-shadow: 0 8px 20px rgba(30, 58, 138, 0.16);
}

.cta-card h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.cta-card p {
  margin: 4px 0 0;
  font-size: 12px;
  color: #DBEAFE;
}

.cta-btn {
  align-self: flex-start;
  margin-top: 16px;
  background: #FFFFFF;
  color: #1E3A8A;
  border: none;
  border-radius: 10px;
  padding: 10px 16px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  position: relative;
  z-index: 2;
  transition: 0.15s;
}

.cta-btn:hover {
  background: #EFF6FF;
}

.cta-watermark {
  position: absolute;
  right: -16px;
  bottom: -22px;
  width: 110px;
  height: 110px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.info-card {
  padding: 24px;
  display: flex;
  align-items: center;
  gap: 16px;
}

.info-icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: #F1F5F9;
  color: #334155;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.info-content {
  flex: 1;
  min-width: 0;
}

.info-content h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  color: #1E293B;
}

.info-content p {
  margin: 3px 0 0;
  font-size: 12px;
  color: #94A3B8;
}

.stock-track {
  width: 100%;
  max-width: 170px;
  height: 6px;
  background: #F1F5F9;
  border-radius: 999px;
  overflow: hidden;
  margin-top: 12px;
}

.stock-fill {
  height: 100%;
  background: #10B981;
  border-radius: 999px;
}

.nps-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

.stars {
  display: flex;
  color: #FACC15;
}

.nps-row strong {
  font-size: 14px;
  color: #1E293B;
}

/* Modal */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 50;
}

.modal-box {
  background: #FFFFFF;
  border-radius: 16px;
  width: 100%;
  max-width: 420px;
  max-height: 92vh;
  overflow-y: auto;
  padding: 24px;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.14);
}

.modal-box--wide {
  max-width: 780px;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}

.modal-header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.modal-header button {
  background: none;
  border: none;
  font-size: 22px;
  color: #94A3B8;
  cursor: pointer;
}

.modal-details {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 16px;
  font-size: 13px;
}

.details-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;
}

.modal-details p {
  margin: 0;
}

.last-note {
  padding-top: 8px;
  border-top: 1px solid #F1F5F9;
}

.itens-box {
  margin-top: 4px;
  padding: 12px 14px;
  background: #f8fafc;
  border-radius: 10px;
  border: 1px solid #E2E8F0;
}

.itens-box ul {
  margin: 6px 0 0;
  padding-left: 18px;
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
  text-align: left;
  color: inherit;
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
  min-width: 200px;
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

.modal-fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.modal-box label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  margin-bottom: 4px;
}

.modal-box input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #CBD5E1;
  border-radius: 10px;
  font-size: 13px;
  outline: none;
}

.modal-box input:focus {
  border-color: #2563EB;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}

.btn-cancel {
  background: transparent;
  border: none;
  padding: 8px 14px;
  font-size: 12px;
  font-weight: 600;
  color: #64748B;
  border-radius: 10px;
  cursor: pointer;
}

.btn-submit {
  background: #1E3A8A;
  border: none;
  padding: 8px 16px;
  font-size: 12px;
  font-weight: 600;
  color: #FFFFFF;
  border-radius: 10px;
  cursor: pointer;
}

.btn-submit:disabled {
  opacity: 0.6;
  cursor: progress;
}

/* Transição painel filtros */
.fade-slide-enter-active,
.fade-slide-leave-active {
  transition: all 0.2s ease;
}

.fade-slide-enter-from,
.fade-slide-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

/* Responsividade */
@media (max-width: 1320px) {
  .kpi-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 1150px) {
  .middle-grid,
  .charts-grid {
    grid-template-columns: 1fr;
  }

  .stepper-track {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 860px) {
  .topbar {
    padding: 12px 16px;
  }

  .search-box {
    order: 3;
    max-width: 100%;
    flex-basis: 100%;
  }

  .dashboard-container {
    padding: 16px;
    gap: 18px;
  }

  .bottom-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .kpi-card {
    padding: 14px;
  }

  .kpi-value {
    font-size: 20px;
  }

  .title-badge,
  .btn-primary span,
  .btn-outline span {
    display: none;
  }

  .stepper-track,
  .details-grid {
    grid-template-columns: 1fr;
  }

  .stage-controls {
    justify-content: stretch;
  }

  .stage-note-input,
  .btn-complete-stage {
    max-width: 100%;
    width: 100%;
    justify-content: center;
  }
}

@media print {
  .topbar-actions,
  .cta-card,
  .details-btn,
  .pagination {
    display: none !important;
  }
}
</style>