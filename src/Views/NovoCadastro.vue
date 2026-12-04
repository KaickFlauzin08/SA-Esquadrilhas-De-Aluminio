<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Sidebar from '../Components/Sidebar.vue'
import { getToken, getUsuario } from '../utils/auth'
import UserMenu from '../Components/UserMenu.vue'

type PaymentMethod = 'CARTAO' | 'BOLETO' | 'CHEQUE'

interface UploadedFile {
  name: string
}

const router = useRouter()
const API_URL = import.meta.env.VITE_API_URL || 'https://metalicasapi-b4hsf7d3g3czf4fp.chilecentral-01.azurewebsites.net/api'

const usuarioLogado = getUsuario()
const nomeOperador = computed(() => usuarioLogado?.nome || 'Operador')
const iniciaisOperador = computed(() =>
  nomeOperador.value
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('')
)

function aoNavegar(menu: string) {
  console.log('Menu selecionado:', menu)
}

// Informações do Cliente (CriarOrcamentoDto)
const nomeCompleto = ref<string>('')
const whatsapp = ref<string>('')
const emailCliente = ref<string>('')
const enderecoObra = ref<string>('')

// Especificações Técnicas
const valorOrcamento = ref<number>(0)
const observacoesTecnicas = ref<string>('')

// Itens do projeto (CriarItemOrcamentoDto): cada item tem as suas próprias especificações
interface ItemTecnico {
  descricao: string
  alturaMm: number | null
  larguraMm: number | null
  tipoAbertura: string
  ladoAbertura: string
  posicaoFechadura: string
  localResidencia: string
}

const TIPOS_ABERTURA = ['Correr (2 Folhas)', 'Correr (4 Folhas)', 'Maxim-Ar', 'Pivotante', 'Giro (1 Folha)']
const LADOS_ABERTURA = ['Direita (p/ fora)', 'Esquerda (p/ fora)', 'Direita (p/ dentro)', 'Esquerda (p/ dentro)', 'Bilateral']
const OPCOES_QUANTIDADE = [1, 2, 3, 4, 5]
const MAX_ITENS = 50

function novoItem(): ItemTecnico {
  return {
    descricao: '',
    alturaMm: null,
    larguraMm: null,
    tipoAbertura: TIPOS_ABERTURA[0] ?? '',
    ladoAbertura: LADOS_ABERTURA[0] ?? '',
    posicaoFechadura: '',
    localResidencia: '',
  }
}

const itens = ref<ItemTecnico[]>([])

// Seletor "Itens"
const menuItensAberto = ref<boolean>(false)
const mostrandoMais = ref<boolean>(false)
const quantidadeMais = ref<number | null>(6)
const seletorItensRef = ref<HTMLElement | null>(null)

// Edição de um item (modal)
const itemEditando = ref<number | null>(null)
const tentouSalvarItem = ref<boolean>(false)
const descricaoInputRef = ref<HTMLInputElement | null>(null)
const itemAtual = computed(() => (itemEditando.value === null ? null : (itens.value[itemEditando.value] ?? null)))

// Obrigatórios: descrição, altura e largura (os demais têm valor padrão ou são opcionais)
function itemCompleto(item: ItemTecnico): boolean {
  return item.descricao.trim() !== '' && Number(item.alturaMm) > 0 && Number(item.larguraMm) > 0
}

function itemTemDados(item: ItemTecnico): boolean {
  return (
    item.descricao.trim() !== '' ||
    Number(item.alturaMm) > 0 ||
    Number(item.larguraMm) > 0 ||
    item.posicaoFechadura.trim() !== '' ||
    item.localResidencia.trim() !== ''
  )
}

const itensCompletos = computed(() => itens.value.filter(itemCompleto).length)

function resumoItem(item: ItemTecnico): string {
  if (!itemTemDados(item)) return 'Clique para preencher'
  const medidas = Number(item.larguraMm) > 0 && Number(item.alturaMm) > 0 ? `${item.larguraMm} × ${item.alturaMm} mm` : 'medidas pendentes'
  return item.descricao.trim() ? `${item.descricao.trim()} — ${medidas}` : medidas
}

function alternarMenuItens() {
  menuItensAberto.value = !menuItensAberto.value
  mostrandoMais.value = false
}

function fecharMenuItens() {
  menuItensAberto.value = false
  mostrandoMais.value = false
}

// Aumenta ou diminui a lista mantendo o que já foi preenchido
function definirQuantidade(quantidade: number) {
  const novo = Math.max(1, Math.min(MAX_ITENS, Math.floor(quantidade)))
  const atual = itens.value.length

  if (novo < atual) {
    const perdera = itens.value.slice(novo).some(itemTemDados)
    if (perdera && !window.confirm(`Reduzir para ${novo} ${novo === 1 ? 'item' : 'itens'} vai descartar os dados dos itens ${novo + 1} a ${atual}. Continuar?`)) {
      return
    }
    itens.value.splice(novo)
  } else {
    for (let i = atual; i < novo; i++) itens.value.push(novoItem())
  }
  fecharMenuItens()
}

function aplicarMais() {
  definirQuantidade(Math.max(6, Number(quantidadeMais.value) || 6))
}

function aoClicarFora(event: MouseEvent) {
  const alvo = event.target as Node | null
  if (menuItensAberto.value && seletorItensRef.value && alvo && !seletorItensRef.value.contains(alvo)) {
    fecharMenuItens()
  }
}

onMounted(() => document.addEventListener('click', aoClicarFora))
onBeforeUnmount(() => document.removeEventListener('click', aoClicarFora))

async function abrirItem(indice: number) {
  itemEditando.value = indice
  tentouSalvarItem.value = false
  await nextTick()
  descricaoInputRef.value?.focus()
}

// Os campos do modal editam o próprio item: fechar a tela nunca apaga o que foi digitado
function fecharItem() {
  itemEditando.value = null
}

function salvarItem(irParaProximo: boolean) {
  const indice = itemEditando.value
  const item = itemAtual.value
  if (indice === null || !item) return

  tentouSalvarItem.value = true
  if (!itemCompleto(item)) return

  if (irParaProximo && indice < itens.value.length - 1) {
    abrirItem(indice + 1)
  } else {
    fecharItem()
  }
}

// Condição de Pagamento (CriarParcelaPagamentoDto)
const condicaoPagamento = ref<PaymentMethod>('CARTAO')
const enviando = ref<boolean>(false)

// Upload de Arquivos
const fileInputRef = ref<HTMLInputElement | null>(null)
const isDragging = ref<boolean>(false)
const arquivos = ref<UploadedFile[]>([])

function abrirSeletorArquivo() {
  fileInputRef.value?.click()
}

function adicionarArquivos(fileList: FileList | null) {
  if (!fileList) return
  Array.from(fileList).forEach((file) => {
    arquivos.value.push({ name: file.name })
  })
}

function aoSelecionarArquivo(event: Event) {
  const target = event.target as HTMLInputElement
  adicionarArquivos(target.files)
  target.value = ''
}

function aoSoltarArquivo(event: DragEvent) {
  isDragging.value = false
  adicionarArquivos(event.dataTransfer?.files ?? null)
}

function removerArquivo(index: number) {
  arquivos.value.splice(index, 1)
}

function voltarPagina() {
  router.back()
}

async function validarMedicao() {
  if (!nomeCompleto.value.trim()) {
    alert('Informe o nome completo do cliente.')
    return
  }

  if (itens.value.length === 0) {
    alert('Selecione a quantidade em "Itens" e preencha as especificações de cada item.')
    return
  }

  const primeiroIncompleto = itens.value.findIndex((item) => !itemCompleto(item))
  if (primeiroIncompleto !== -1) {
    const faltam = itens.value.map((item, i) => (itemCompleto(item) ? 0 : i + 1)).filter(Boolean)
    alert(`Preencha descrição, altura e largura ${faltam.length === 1 ? 'do item' : 'dos itens'}: ${faltam.join(', ')}.`)
    abrirItem(primeiroIncompleto)
    return
  }

  if (enviando.value) return
  enviando.value = true
  let orcamentoSemProjetoId: number | null = null

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  }

  try {
    const prazoEntrega = new Date()
    prazoEntrega.setDate(prazoEntrega.getDate() + 45)

    // 1. Cadastra o Orçamento (POST /api/orcamento/cadastrar)
    const resOrc = await fetch(`${API_URL}/orcamento/cadastrar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        usuarioId: usuarioLogado?.id || 1,
        nomeCliente: nomeCompleto.value.trim(),
        telefoneCliente: whatsapp.value.trim(),
        emailCliente: emailCliente.value.trim(),
        enderecoObra: enderecoObra.value.trim(),
        prazoEstimado: prazoEntrega.toISOString(),
        valorTotal: 0,
        status: 'RASCUNHO',
      }),
    })

    if (!resOrc.ok) throw new Error('Falha ao cadastrar orçamento.')
    const orcamentoCriado = await resOrc.json()
    const orcamentoId: number = orcamentoCriado.id
    orcamentoSemProjetoId = orcamentoId

    // 2. Cadastra cada item com as suas próprias especificações (POST /api/orcamento/itens/cadastrar).
    //    O valor do projeto é dividido entre os itens (a API soma valorUnitario x quantidade no total).
    const valorTotal = Number(valorOrcamento.value) || 0
    const totalItens = itens.value.length
    const valorBase = Math.floor((valorTotal * 100) / totalItens) / 100

    for (let i = 0; i < totalItens; i++) {
      const item = itens.value[i]
      if (!item) continue
      const local = item.localResidencia.trim()
      const valorUnitario = i === totalItens - 1 ? Math.round((valorTotal - valorBase * (totalItens - 1)) * 100) / 100 : valorBase

      const resItem = await fetch(`${API_URL}/orcamento/itens/cadastrar`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          orcamentoId,
          descricaoItem: local ? `${item.descricao.trim()} - ${local}` : item.descricao.trim(),
          altura: Number(item.alturaMm),
          largura: Number(item.larguraMm),
          tipoAbertura: item.tipoAbertura,
          ladoAbertura: item.ladoAbertura,
          posicaoFechadura: item.posicaoFechadura.trim(),
          valorUnitario,
          quantidade: 1,
        }),
      })
      if (!resItem.ok) throw new Error(`Falha ao cadastrar o item ${i + 1}.`)
    }

    // 3. Cadastra a Parcela de Pagamento (POST /api/orcamento/parcelas/cadastrar)
    await fetch(`${API_URL}/orcamento/parcelas/cadastrar`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        orcamentoId,
        formaPagamento: condicaoPagamento.value,
        valor: Number(valorOrcamento.value) || 0,
        dataVencimento: new Date().toISOString(),
        statusPagamento: 'PENDENTE',
      }),
    })

    // 4. Aprova o Orçamento -> OrcamentoController cria o Projeto automaticamente
    await fetch(`${API_URL}/orcamento/${orcamentoId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        nomeCliente: nomeCompleto.value.trim(),
        telefoneCliente: whatsapp.value.trim(),
        emailCliente: emailCliente.value.trim(),
        enderecoObra: enderecoObra.value.trim(),
        prazoEstimado: prazoEntrega.toISOString(),
        valorTotal: Number(valorOrcamento.value) || 0,
        status: 'APROVADO',
      }),
    })

    orcamentoSemProjetoId = null

    // 5. Busca o projeto recém-criado para registrar a medição final e observações técnicas
    const resProjetos = await fetch(`${API_URL}/projeto`, { headers })
    if (resProjetos.ok) {
      const projetos = await resProjetos.json()
      const projetoCriado = projetos.find((p: any) => p.orcamentoId === orcamentoId)

      if (projetoCriado) {
        await fetch(`${API_URL}/projeto/${projetoCriado.id}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            tecnicoId: usuarioLogado?.id || null,
            dataMedicaoFinal: new Date().toISOString(),
            prazoFinalEntrega: prazoEntrega.toISOString(),
            statusProducao: 'EM_PRODUCAO',
          }),
        })

        const resumoObs = [
          observacoesTecnicas.value.trim(),
          arquivos.value.length ? `Anexos: ${arquivos.value.map((a) => a.name).join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' | ')

        if (resumoObs) {
          await fetch(`${API_URL}/registroobra/cadastrar`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              projetoId: projetoCriado.id,
              usuarioId: usuarioLogado?.id || 1,
              etapaProcesso: 'MEDICAO_FINAL',
              tipoOcorrencia: 'NENHUMA',
              descricao: resumoObs,
              fotoUrl: arquivos.value[0]?.name || '',
              resolvido: true,
            }),
          })
        }
      }
    }

    alert('Medição validada e projeto enviado para produção!')
    router.push('/projetos')
  } catch (err) {
    console.error('Erro ao validar medição:', err)

    // Se algum item falhou, desfaz o orçamento criado para não ficar um cadastro pela metade
    if (orcamentoSemProjetoId !== null) {
      await fetch(`${API_URL}/orcamento/${orcamentoSemProjetoId}`, { method: 'DELETE', headers }).catch(() => undefined)
    }

    if (err instanceof Error && err.message.startsWith('Falha')) {
      alert(`${err.message} O cadastro foi cancelado, tente novamente.`)
    } else {
      alert('Erro ao salvar medição na API. Verifique a conexão com o servidor.')
    }
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <div class="layout-wrapper">
    <Sidebar @navigate="aoNavegar" />

    <main class="main-area">
      <!-- Topbar -->
      <header class="topbar">
        <div class="topbar-inner">
          <div class="topbar-left">
            <button type="button" class="back-btn" aria-label="Voltar" @click="voltarPagina">
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            </button>
            <h1 class="page-title">Novo Cadastro e Medição Final</h1>
          </div>

          <UserMenu />
        </div>
      </header>

      <!-- Conteúdo do Formulário -->
      <form class="form-container" @submit.prevent="validarMedicao">
        <div class="columns-grid">
          <!-- COLUNA ESQUERDA -->
          <div class="column-stack">
            <!-- Card 1: Informações do Cliente -->
            <section class="card">
              <div class="card-header">
                <div class="card-icon blue">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                  </svg>
                </div>
                <h2>Informações do Cliente</h2>
              </div>

              <div class="fields-stack">
                <div class="field-group">
                  <label>NOME COMPLETO *</label>
                  <input
                    v-model="nomeCompleto"
                    type="text"
                    required
                    class="input-soft"
                    placeholder="Ex: Marina Lins de Albuquerque"
                  />
                </div>

                <div class="two-cols">
                  <div class="field-group">
                    <label>WHATSAPP</label>
                    <div class="input-with-icon">
                      <svg class="wa-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.758.459 3.475 1.331 4.988L2 22l5.184-1.359a9.927 9.927 0 004.847 1.258h.004c5.515 0 9.968-4.453 9.968-9.969A9.93 9.93 0 0019.08 4.91 9.914 9.914 0 0012.031 2zm5.816 14.258c-.245.691-1.425 1.321-1.976 1.404-.507.076-1.148.108-1.853-.116-.428-.136-.977-.318-1.678-.621-2.951-1.274-4.878-4.244-5.025-4.44-.147-.196-1.2-1.596-1.2-3.045s.76-2.161 1.03-2.456c.27-.295.589-.369.785-.369.196 0 .393.002.564.01.181.009.423-.069.662.505.245.59.834 2.038.908 2.185.073.148.122.32.024.516-.098.197-.147.32-.294.491-.147.172-.309.384-.441.516-.147.147-.3.306-.129.601.172.295.763 1.258 1.638 2.038 1.126 1.003 2.075 1.314 2.37 1.461.294.148.466.123.638-.073.172-.197.736-.86.932-1.155.197-.295.393-.246.663-.147.27.098 1.718.81 2.012.958.295.147.491.221.564.344.074.123.074.713-.171 1.404z" />
                      </svg>
                      <input
                        v-model="whatsapp"
                        type="text"
                        class="input-soft has-icon"
                        placeholder="(11) 99999-0000"
                      />
                    </div>
                  </div>

                  <div class="field-group">
                    <label>E-MAIL DO CLIENTE</label>
                    <input
                      v-model="emailCliente"
                      type="email"
                      class="input-soft"
                      placeholder="cliente@email.com"
                    />
                  </div>
                </div>

                <div class="field-group">
                  <label>ENDEREÇO DA OBRA</label>
                  <input
                    v-model="enderecoObra"
                    type="text"
                    class="input-soft"
                    placeholder="Rua, Número, Bairro, Cidade - UF"
                  />
                </div>
              </div>
            </section>

            <!-- Card 2: Upload de Projetos & Desenhos -->
            <section class="card">
              <div class="card-header">
                <div class="card-icon indigo">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M19.35 10.04A7.49 7.49 0 0012 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 000 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
                  </svg>
                </div>
                <h2>Upload de Projetos &amp; Desenhos</h2>
              </div>

              <input
                ref="fileInputRef"
                type="file"
                class="hidden-input"
                accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg"
                multiple
                @change="aoSelecionarArquivo"
              />

              <div
                :class="['dropzone', { dragging: isDragging }]"
                @dragover.prevent="isDragging = true"
                @dragleave.prevent="isDragging = false"
                @drop.prevent="aoSoltarArquivo"
              >
                <div class="pdf-badge">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                    <path d="M6 2h8l6 6v12a2 2 0 01-2 2H6a2 2 0 01-2-2V4a2 2 0 012-2z" fill="#EF4444" />
                    <path d="M14 2v6h6" fill="#FCA5A5" />
                    <text x="12" y="17.5" text-anchor="middle" fill="#FFFFFF" font-size="6.2" font-weight="700" font-family="sans-serif">PDF</text>
                  </svg>
                </div>

                <p class="drop-title">Arraste seu PDF ou DWG aqui</p>
                <p class="drop-subtitle">Formatos aceitos: PDF, DXF, PNG, JPG (Máx 25MB)</p>

                <button type="button" class="select-file-btn" @click="abrirSeletorArquivo">
                  Selecionar Arquivo
                </button>
              </div>

              <div v-if="arquivos.length > 0" class="files-list">
                <div v-for="(arquivo, idx) in arquivos" :key="`${arquivo.name}-${idx}`" class="file-item">
                  <div class="file-info">
                    <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24" class="file-doc-icon">
                      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm1 7V3.5L18.5 9H15z" />
                    </svg>
                    <span class="file-name">{{ arquivo.name }}</span>
                  </div>
                  <button
                    type="button"
                    class="remove-file-btn"
                    title="Remover arquivo"
                    @click="removerArquivo(idx)"
                  >
                    &times;
                  </button>
                </div>
              </div>
            </section>
          </div>

          <!-- COLUNA DIREITA -->
          <div class="column-stack">
            <!-- Card 3: Especificações Técnicas (Medição Final) -->
            <section class="card">
              <div class="card-header">
                <div class="card-icon orange">
                  <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M4 5v14a1 1 0 001 1h14M8 20v-3m4 3v-2m4 2v-3M4 9h3m-3 4h2m-2 4h3" />
                  </svg>
                </div>
                <h2>Especificações Técnicas (Medição Final)</h2>
              </div>

              <div class="fields-stack">
                <div class="field-group">
                  <label>ITENS DO PROJETO</label>

                  <div ref="seletorItensRef" class="itens-picker" @keydown.esc="fecharMenuItens">
                    <button
                      type="button"
                      class="itens-btn"
                      aria-haspopup="listbox"
                      :aria-expanded="menuItensAberto"
                      @click="alternarMenuItens"
                    >
                      <span class="itens-btn-label">
                        Itens
                        <span v-if="itens.length" class="itens-badge">{{ itens.length }}</span>
                      </span>
                      <svg class="itens-chevron" :class="{ open: menuItensAberto }" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    <div v-if="menuItensAberto" class="itens-menu" role="listbox">
                      <template v-if="!mostrandoMais">
                        <button
                          v-for="n in OPCOES_QUANTIDADE"
                          :key="n"
                          type="button"
                          role="option"
                          class="itens-option"
                          :class="{ active: itens.length === n }"
                          :aria-selected="itens.length === n"
                          @click="definirQuantidade(n)"
                        >
                          {{ n }} {{ n === 1 ? 'item' : 'itens' }}
                        </button>
                        <button
                          type="button"
                          role="option"
                          class="itens-option"
                          :class="{ active: itens.length > 5 }"
                          :aria-selected="itens.length > 5"
                          @click="mostrandoMais = true"
                        >
                          Mais de 5 itens
                        </button>
                      </template>

                      <div v-else class="itens-mais">
                        <label for="quantidade-mais">QUANTOS ITENS? (6 A {{ MAX_ITENS }})</label>
                        <input
                          id="quantidade-mais"
                          v-model.number="quantidadeMais"
                          type="number"
                          min="6"
                          :max="MAX_ITENS"
                          class="input-soft"
                          @keydown.enter.prevent="aplicarMais"
                        />
                        <div class="itens-mais-actions">
                          <button type="button" class="btn-cancel" @click="mostrandoMais = false">Voltar</button>
                          <button type="button" class="select-file-btn" @click="aplicarMais">Aplicar</button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <template v-if="itens.length">
                    <p class="itens-progress">
                      {{ itensCompletos }} de {{ itens.length }} {{ itens.length === 1 ? 'item preenchido' : 'itens preenchidos' }}
                    </p>
                    <div class="itens-grid">
                      <button
                        v-for="(item, i) in itens"
                        :key="i"
                        type="button"
                        class="item-card"
                        :class="{ done: itemCompleto(item) }"
                        @click="abrirItem(i)"
                      >
                        <span class="item-num">{{ i + 1 }}</span>
                        <span class="item-info">
                          <strong>Item {{ i + 1 }}</strong>
                          <small>{{ resumoItem(item) }}</small>
                        </span>
                        <span class="item-status">
                          <svg v-if="itemCompleto(item)" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.6">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          <span v-else>Preencher</span>
                        </span>
                      </button>
                    </div>
                  </template>
                  <p v-else class="itens-vazio">Selecione a quantidade de itens e preencha as especificações de cada um.</p>
                </div>

                <div class="field-group">
                  <label>VALOR DO PROJETO (R$)</label>
                  <input
                    v-model.number="valorOrcamento"
                    type="number"
                    step="0.01"
                    min="0"
                    class="input-soft"
                    placeholder="0,00"
                  />
                </div>

                <div class="field-group">
                  <label>OBSERVAÇÕES TÉCNICAS</label>
                  <textarea
                    v-model="observacoesTecnicas"
                    rows="3"
                    class="textarea-outlined"
                    placeholder="Detalhes sobre soleira, pingadeira ou vãos..."
                  ></textarea>
                </div>
              </div>
            </section>

            <!-- Card 4: Condição de Pagamento -->
            <section class="card">
              <div class="card-header">
                <div class="card-icon emerald">
                  <svg width="18" height="18" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z" />
                  </svg>
                </div>
                <h2>Condição de Pagamento</h2>
              </div>

              <div class="payment-grid">
                <label :class="['payment-card', { selected: condicaoPagamento === 'CARTAO' }]">
                  <input v-model="condicaoPagamento" type="radio" value="CARTAO" class="sr-only" />
                  <span class="radio-indicator"></span>
                  <svg width="22" height="22" fill="currentColor" viewBox="0 0 24 24" class="payment-icon">
                    <path d="M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z" />
                  </svg>
                  <span class="payment-label">Cartão</span>
                </label>

                <label :class="['payment-card', { selected: condicaoPagamento === 'BOLETO' }]">
                  <input v-model="condicaoPagamento" type="radio" value="BOLETO" class="sr-only" />
                  <span class="radio-indicator"></span>
                  <svg width="22" height="22" fill="currentColor" viewBox="0 0 24 24" class="payment-icon">
                    <path d="M2 6h2v12H2V6zm3 0h1v12H5V6zm2 0h3v12H7V6zm4 0h1v12h-1V6zm3 0h2v12h-2V6zm3 0h1v12h-1V6zm2 0h3v12h-3V6z" />
                  </svg>
                  <span class="payment-label">Boleto</span>
                </label>

                <label :class="['payment-card', { selected: condicaoPagamento === 'CHEQUE' }]">
                  <input v-model="condicaoPagamento" type="radio" value="CHEQUE" class="sr-only" />
                  <span class="radio-indicator"></span>
                  <svg width="22" height="22" fill="currentColor" viewBox="0 0 24 24" class="payment-icon">
                    <path d="M3 6h18v12H3V6zm2 2v8h14V8H5zm2 2h4v4H7v-4zm6 0h4v1.5h-4V10zm0 2.5h4V14h-4v-1.5z" />
                  </svg>
                  <span class="payment-label">Cheque</span>
                </label>
              </div>
            </section>
          </div>
        </div>

        <!-- Rodapé de Ações -->
        <footer class="form-footer">
          <div class="footer-info">
            <div class="delivery-estimate">
              <span class="estimate-label">PREVISÃO DE ENTREGA</span>
              <strong class="estimate-value">Até 45 dias úteis</strong>
            </div>

            <div class="warning-note">
              <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
              </svg>
              <span>Atenção: Revise as medidas antes de validar.</span>
            </div>
          </div>

          <div class="footer-actions">
            <button type="button" class="btn-cancel" @click="voltarPagina">
              Cancelar
            </button>
            <button type="submit" class="btn-validate" :disabled="enviando">
              <span>{{ enviando ? 'Salvando...' : 'Validar Medição' }}</span>
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7m-6 6l4 4L23 7" />
              </svg>
            </button>
          </div>
        </footer>
      </form>

      <!-- Especificações técnicas de um item -->
      <Teleport to="body">
        <div v-if="itemAtual && itemEditando !== null" class="modal-overlay" @keydown.esc="fecharItem">
          <div class="modal-card" role="dialog" aria-modal="true" :aria-label="`Item ${itemEditando + 1}`">
            <div class="modal-header">
              <div>
                <h2>Item {{ itemEditando + 1 }}</h2>
                <p>de {{ itens.length }} · especificações técnicas</p>
              </div>
              <button type="button" class="modal-close" aria-label="Fechar" @click="fecharItem">×</button>
            </div>

            <div class="fields-stack">
              <div class="field-group">
                <label for="item-descricao">DESCRIÇÃO DO ITEM *</label>
                <input
                  id="item-descricao"
                  ref="descricaoInputRef"
                  v-model="itemAtual.descricao"
                  type="text"
                  class="input-soft"
                  :class="{ invalid: tentouSalvarItem && !itemAtual.descricao.trim() }"
                  placeholder="Ex.: Janela da sala"
                />
              </div>

              <div class="two-cols">
                <div class="field-group">
                  <label for="item-altura">ALTURA (MM) *</label>
                  <input
                    id="item-altura"
                    v-model.number="itemAtual.alturaMm"
                    type="number"
                    min="1"
                    class="input-soft"
                    :class="{ invalid: tentouSalvarItem && !(Number(itemAtual.alturaMm) > 0) }"
                    placeholder="1500"
                  />
                </div>
                <div class="field-group">
                  <label for="item-largura">LARGURA (MM) *</label>
                  <input
                    id="item-largura"
                    v-model.number="itemAtual.larguraMm"
                    type="number"
                    min="1"
                    class="input-soft"
                    :class="{ invalid: tentouSalvarItem && !(Number(itemAtual.larguraMm) > 0) }"
                    placeholder="1200"
                  />
                </div>
              </div>

              <div class="two-cols">
                <div class="field-group">
                  <label for="item-tipo">TIPO DE ABERTURA</label>
                  <div class="select-wrapper">
                    <select id="item-tipo" v-model="itemAtual.tipoAbertura" class="select-outlined">
                      <option v-for="tipo in TIPOS_ABERTURA" :key="tipo" :value="tipo">{{ tipo }}</option>
                    </select>
                    <svg class="chevron-icon" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
                <div class="field-group">
                  <label for="item-lado">LADO DE ABERTURA</label>
                  <div class="select-wrapper">
                    <select id="item-lado" v-model="itemAtual.ladoAbertura" class="select-outlined">
                      <option v-for="lado in LADOS_ABERTURA" :key="lado" :value="lado">{{ lado }}</option>
                    </select>
                    <svg class="chevron-icon" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
              </div>

              <div class="two-cols">
                <div class="field-group">
                  <label for="item-fechadura">POSIÇÃO FECHADURA</label>
                  <input id="item-fechadura" v-model="itemAtual.posicaoFechadura" type="text" class="input-soft" placeholder="Centralizada a 1.10m" />
                </div>
                <div class="field-group">
                  <label for="item-local">LOCAL NA RESIDÊNCIA</label>
                  <input id="item-local" v-model="itemAtual.localResidencia" type="text" class="input-soft" placeholder="Sala" />
                </div>
              </div>
            </div>

            <p v-if="tentouSalvarItem && !itemCompleto(itemAtual)" class="field-error">
              Preencha a descrição, a altura e a largura do item.
            </p>

            <div class="modal-actions">
              <button type="button" class="btn-cancel" @click="fecharItem">Fechar</button>
              <button v-if="itemEditando < itens.length - 1" type="button" class="select-file-btn" @click="salvarItem(true)">
                Salvar e próximo
              </button>
              <button type="button" class="btn-validate" @click="salvarItem(false)">Salvar item</button>
            </div>
          </div>
        </div>
      </Teleport>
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
  background: #FFFFFF;
  border-bottom: 1px solid #F1F5F9;
  padding: 14px 28px;
  position: sticky;
  top: 0;
  z-index: 20;
}

.topbar-inner {
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.back-btn {
  background: transparent;
  border: none;
  color: #64748B;
  padding: 6px;
  border-radius: 8px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: 0.15s;
}

.back-btn:hover {
  background: #F1F5F9;
  color: #1E293B;
}

.page-title {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: #1E293B;
}

.operator-box {
  display: flex;
  align-items: center;
  gap: 12px;
}

.operator-info {
  display: flex;
  flex-direction: column;
  text-align: right;
}

.operator-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #94A3B8;
}

.operator-name {
  font-size: 13px;
  font-weight: 700;
  color: #1E293B;
}

.operator-avatar-initials {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: #1E3A8A;
  color: #FFFFFF;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid #E2E8F0;
}

/* Container Principal */
.form-container {
  max-width: 1120px;
  width: 100%;
  margin: 0 auto;
  padding: 28px 24px 36px;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 28px;
}

.columns-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  align-items: start;
}

.column-stack {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

/* Cards */
.card {
  background: #FFFFFF;
  border-radius: 18px;
  border: 1px solid #F1F5F9;
  padding: 24px;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.03);
}

.card-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
}

.card-header h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #1E293B;
}

.card-icon {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.card-icon.blue { background: #DBEAFE; color: #1E3A8A; }
.card-icon.indigo { background: #EEF2FF; color: #4F46E5; }
.card-icon.orange { background: #FFEDD5; color: #EA580C; }
.card-icon.emerald { background: #DCFCE7; color: #16A34A; }

/* Campos de Formulário */
.fields-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.two-cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-group label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #64748B;
  text-transform: uppercase;
}

.input-soft {
  width: 100%;
  background: #F1F5F9;
  border: 1px solid transparent;
  border-radius: 10px;
  padding: 11px 14px;
  font-size: 13px;
  color: #1E293B;
  outline: none;
  transition: 0.15s;
}

.input-soft::placeholder {
  color: #9CA3AF;
}

.input-soft:focus {
  background: #FFFFFF;
  border-color: #93C5FD;
  box-shadow: 0 0 0 3px #EFF6FF;
}

.input-with-icon {
  position: relative;
  display: flex;
  align-items: center;
}

.wa-icon {
  position: absolute;
  left: 12px;
  color: #10B981;
  pointer-events: none;
}

.input-soft.has-icon {
  padding-left: 36px;
}

.select-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.select-outlined {
  width: 100%;
  appearance: none;
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  padding: 10px 36px 10px 14px;
  font-size: 13px;
  font-weight: 600;
  color: #1E293B;
  outline: none;
  cursor: pointer;
  transition: 0.15s;
}

.select-outlined:focus {
  border-color: #2563EB;
  box-shadow: 0 0 0 3px #EFF6FF;
}

.chevron-icon {
  position: absolute;
  right: 12px;
  color: #64748B;
  pointer-events: none;
}

.textarea-outlined {
  width: 100%;
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  padding: 11px 14px;
  font-size: 13px;
  font-family: inherit;
  color: #1E293B;
  resize: vertical;
  outline: none;
  transition: 0.15s;
}

.textarea-outlined::placeholder {
  color: #9CA3AF;
}

.textarea-outlined:focus {
  border-color: #2563EB;
  box-shadow: 0 0 0 3px #EFF6FF;
}

/* Upload Dropzone */
.hidden-input {
  display: none;
}

.dropzone {
  border: 1.5px dashed #CBD5E1;
  border-radius: 14px;
  background: #FAFBFD;
  padding: 28px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  transition: 0.2s;
}

.dropzone.dragging {
  border-color: #2563EB;
  background: #EFF6FF;
}

.pdf-badge {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: #FFFFFF;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 14px;
}

.drop-title {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: #1E293B;
}

.drop-subtitle {
  margin: 4px 0 16px;
  font-size: 11px;
  color: #94A3B8;
}

.select-file-btn {
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  color: #1E3A8A;
  font-size: 12px;
  font-weight: 700;
  padding: 8px 18px;
  border-radius: 9px;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  transition: 0.15s;
}

.select-file-btn:hover {
  background: #EFF6FF;
  border-color: #93C5FD;
}

.files-list {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.file-item {
  background: #F1F5F9;
  border-radius: 10px;
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.file-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.file-doc-icon {
  color: #64748B;
}

.file-name {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
}

.remove-file-btn {
  background: transparent;
  border: none;
  color: #EF4444;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
}

.remove-file-btn:hover {
  background: #FEE2E2;
}

/* Condição de Pagamento */
.payment-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

.payment-card {
  position: relative;
  border: 1.5px solid #E2E8F0;
  background: #FFFFFF;
  border-radius: 14px;
  padding: 18px 12px 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  transition: 0.15s;
}

.payment-card:hover {
  border-color: #93C5FD;
}

.payment-card.selected {
  border-color: #1E3A8A;
  background: #FAFBFD;
}

.radio-indicator {
  position: absolute;
  top: 10px;
  right: 10px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 1.5px solid #CBD5E1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.payment-card.selected .radio-indicator {
  border-color: #1E3A8A;
}

.payment-card.selected .radio-indicator::after {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #1E3A8A;
}

.payment-icon {
  color: #94A3B8;
}

.payment-card.selected .payment-icon {
  color: #1E293B;
}

.payment-label {
  font-size: 12px;
  font-weight: 700;
  color: #475569;
}

.payment-card.selected .payment-label {
  color: #1E293B;
}

/* Footer */
.form-footer {
  border-top: 1px solid #E2E8F0;
  padding-top: 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.footer-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 28px;
}

.delivery-estimate {
  display: flex;
  flex-direction: column;
}

.estimate-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #94A3B8;
}

.estimate-value {
  font-size: 15px;
  font-weight: 700;
  color: #1E293B;
  margin-top: 2px;
}

.warning-note {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #F59E0B;
  font-size: 12px;
  font-weight: 600;
}

.footer-actions {
  display: flex;
  align-items: center;
  gap: 18px;
}

.btn-cancel {
  background: transparent;
  border: none;
  color: #475569;
  font-size: 13px;
  font-weight: 600;
  padding: 10px 14px;
  border-radius: 10px;
  cursor: pointer;
}

.btn-cancel:hover {
  background: #F1F5F9;
  color: #1E293B;
}

.btn-validate {
  background: #1E3A8A;
  color: #FFFFFF;
  border: none;
  border-radius: 12px;
  padding: 13px 24px;
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  box-shadow: 0 6px 14px rgba(30, 58, 138, 0.22);
  transition: 0.15s;
}

.btn-validate:hover {
  background: #1E40AF;
}

.btn-validate:disabled {
  opacity: 0.6;
  cursor: progress;
}

/* Responsividade */
@media (max-width: 960px) {
  .columns-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .two-cols,
  .payment-grid {
    grid-template-columns: 1fr;
  }

  .operator-info {
    display: none;
  }
}
/* Itens do projeto (seletor "Itens" + cartões) */
.itens-picker {
  position: relative;
}

.itens-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  color: #1E293B;
  cursor: pointer;
  transition: 0.15s;
}

.itens-btn:hover,
.itens-btn:focus-visible {
  border-color: #2563EB;
  box-shadow: 0 0 0 3px #EFF6FF;
  outline: none;
}

.itens-btn-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.itens-badge {
  min-width: 22px;
  padding: 1px 7px;
  border-radius: 999px;
  background: #DBEAFE;
  color: #1E3A8A;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
}

.itens-chevron {
  color: #64748B;
  transition: transform 0.15s;
}

.itens-chevron.open {
  transform: rotate(180deg);
}

.itens-menu {
  position: absolute;
  z-index: 20;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  background: #FFFFFF;
  border: 1px solid #E2E8F0;
  border-radius: 12px;
  padding: 6px;
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12);
}

.itens-option {
  display: block;
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 8px;
  padding: 9px 12px;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  color: #334155;
  cursor: pointer;
}

.itens-option:hover {
  background: #F1F5F9;
}

.itens-option.active {
  background: #EFF6FF;
  color: #1E3A8A;
}

.itens-mais {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
}

.itens-mais-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.itens-progress {
  margin: 14px 0 0;
  font-size: 12px;
  font-weight: 600;
  color: #64748B;
}

.itens-vazio {
  margin: 12px 0 0;
  font-size: 12px;
  color: #94A3B8;
}

.itens-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 10px;
  margin-top: 10px;
}

.item-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  text-align: left;
  background: #F8FAFC;
  border: 1px solid #E2E8F0;
  border-radius: 12px;
  padding: 10px 12px;
  font-family: inherit;
  cursor: pointer;
  transition: 0.15s;
}

.item-card:hover {
  border-color: #93C5FD;
  background: #FFFFFF;
}

.item-card.done {
  background: #F0FDF4;
  border-color: #BBF7D0;
}

.item-num {
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: #E2E8F0;
  color: #475569;
  font-size: 12px;
  font-weight: 700;
  display: grid;
  place-items: center;
}

.item-card.done .item-num {
  background: #DCFCE7;
  color: #16A34A;
}

.item-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item-info strong {
  font-size: 13px;
  color: #1E293B;
}

.item-info small {
  font-size: 11px;
  color: #64748B;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-status {
  flex: none;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #D97706;
}

.item-card.done .item-status {
  color: #16A34A;
}

.input-soft.invalid {
  background: #FEF2F2;
  border-color: #FCA5A5;
}

.field-error {
  margin: 12px 0 0;
  font-size: 12px;
  font-weight: 600;
  color: #DC2626;
}

/* Modal de edição do item */
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(15, 23, 42, 0.45);
}

.modal-card {
  width: min(560px, 100%);
  max-height: 92vh;
  overflow-y: auto;
  background: #FFFFFF;
  border-radius: 18px;
  padding: 24px;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.25);
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 20px;
}

.modal-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: #1E293B;
}

.modal-header p {
  margin: 2px 0 0;
  font-size: 12px;
  color: #64748B;
}

.modal-close {
  background: transparent;
  border: none;
  color: #64748B;
  font-size: 24px;
  line-height: 1;
  padding: 2px 8px;
  border-radius: 8px;
  cursor: pointer;
}

.modal-close:hover {
  background: #F1F5F9;
}

.modal-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 22px;
}
</style>