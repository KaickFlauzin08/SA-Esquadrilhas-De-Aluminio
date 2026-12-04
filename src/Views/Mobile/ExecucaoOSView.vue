<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import IconeMobile from '../../Components/IconeMobile.vue'
import './mobile.css'
import {
  carregarObra,
  iniciarExecucao,
  lerFoto,
  marcarItemInstalado,
  podeExecutar,
  salvarFotoEtapa,
  type ItemOrcamento,
  type ObraCompleta,
} from '../../services/api'

const router = useRouter()
const route = useRoute()
const id = Number(route.params.id)

const obra = ref<ObraCompleta | null>(null)
const carregando = ref(true)
const erro = ref('')
const salvandoId = ref<number | null>(null)
const salvandoEtapa = ref<string | null>(null)
const editando = ref<string | null>(null)
const textoDescricao = ref('')

const etapas = [
  { chave: 'INICIO', titulo: 'Início' },
  { chave: 'ANDAMENTO', titulo: 'Andamento' },
  { chave: 'CONCLUIDO', titulo: 'Concluído' },
]

const status = computed(() => obra.value?.projeto.statusProducao ?? '')
const liberado = computed(() => podeExecutar(status.value))

const checklist = computed(() =>
  (obra.value?.itens ?? []).map((item) => ({
    item,
    ok: obra.value?.instalados.includes(item.id) ?? false,
  })),
)
const concluidos = computed(() => checklist.value.filter((c) => c.ok).length)
const todosOk = computed(() => concluidos.value === checklist.value.length)
const podeFinalizar = computed(() => todosOk.value && liberado.value && !obra.value?.bloqueada)

function fotoDaEtapa(chave: string): string | null {
  return obra.value?.fotosEtapa[chave]?.foto ?? null
}

async function carregar() {
  carregando.value = true
  erro.value = ''
  try {
    let dados = await carregarObra(id)
    // Ao abrir a execução de uma obra liberada, ela passa para "Em instalação"
    if (dados.projeto.statusProducao === 'LIBERADO') {
      await iniciarExecucao(dados.projeto)
      dados = await carregarObra(id)
    }
    obra.value = dados
  } catch (e) {
    erro.value = e instanceof Error ? e.message : 'Erro ao carregar a execução.'
  } finally {
    carregando.value = false
  }
}

// Cada item marcado é gravado na hora (RegistroObra). Depois de salvo, não desmarca.
async function marcar(item: ItemOrcamento) {
  if (!obra.value || salvandoId.value !== null) return
  salvandoId.value = item.id
  erro.value = ''
  try {
    await marcarItemInstalado(id, item)
    obra.value.instalados.push(item.id)
  } catch (e) {
    erro.value = e instanceof Error ? e.message : 'Não foi possível salvar o item.'
  } finally {
    salvandoId.value = null
  }
}

// Foto de uma etapa (início, andamento ou conclusão)
async function trocarFoto(chave: string, evento: Event) {
  const input = evento.target as HTMLInputElement
  const arquivo = input.files?.[0]
  input.value = ''
  if (!arquivo || !obra.value) return
  salvandoEtapa.value = chave
  erro.value = ''
  try {
    const foto = await lerFoto(arquivo)
    const descricao = obra.value.fotosEtapa[chave]?.descricao ?? ''
    await salvarFotoEtapa(id, chave, foto, descricao)
    obra.value.fotosEtapa[chave] = { foto, descricao }
  } catch (e) {
    erro.value = e instanceof Error ? e.message : 'Não foi possível salvar a foto.'
  } finally {
    salvandoEtapa.value = null
  }
}

function abrirDescricao(chave: string) {
  if (editando.value === chave) {
    editando.value = null
    return
  }
  editando.value = chave
  textoDescricao.value = obra.value?.fotosEtapa[chave]?.descricao ?? ''
}

async function salvarDescricao(chave: string) {
  if (!obra.value) return
  salvandoEtapa.value = chave
  erro.value = ''
  try {
    const foto = obra.value.fotosEtapa[chave]?.foto ?? null
    await salvarFotoEtapa(id, chave, foto, textoDescricao.value.trim())
    obra.value.fotosEtapa[chave] = { foto, descricao: textoDescricao.value.trim() }
    editando.value = null
  } catch (e) {
    erro.value = e instanceof Error ? e.message : 'Não foi possível salvar a descrição.'
  } finally {
    salvandoEtapa.value = null
  }
}

const irPara = (name: string) => router.push({ name, params: { id } })

onMounted(carregar)
</script>

<template>
  <main class="mobile-page">
    <header class="top">
      <div class="topline">
        <button class="back" type="button" aria-label="Voltar" @click="irPara('DetalhesOS')">‹</button>
        <div>
          <h1>Execução do Serviço</h1>
          <p>OS #{{ id }} · Acompanhamento da instalação</p>
        </div>
      </div>
    </header>
    <section class="content">
      <p v-if="carregando" class="feedback">Carregando...</p>

      <div v-else-if="!obra" class="erro">
        {{ erro || 'Obra não encontrada.' }}
        <button class="secondary" @click="carregar">Tentar novamente</button>
      </div>

      <template v-else>
        <div v-if="erro" class="erro">{{ erro }}</div>
        <div v-if="!liberado && status !== 'CONCLUIDO'" class="notice" style="margin-bottom:13px">
          Esta obra ainda não foi liberada para instalação.
        </div>

        <div class="card">
          <div class="m-head"><p class="m-title">Relatar problema inicial</p><span class="m-tag m-tag-red">Opcional</span></div>
          <p class="m-sub">Relate abaixo:</p>
          <button class="m-btn m-btn-red" @click="irPara('OcorrenciaOS')">
            <IconeMobile nome="warning" :tamanho="16" /> Relatar ocorrência
          </button>
        </div>

        <div class="card">
          <div class="m-head"><p class="m-title">Checklist de itens</p><span class="m-count">{{ concluidos }}/{{ checklist.length }} concluídos</span></div>
          <p v-if="checklist.length === 0" class="m-sub">Nenhum item cadastrado no orçamento desta obra.</p>
          <button
            v-for="c in checklist"
            :key="c.item.id"
            type="button"
            class="m-check-row"
            :class="{ done: c.ok, off: c.ok || !liberado }"
            :disabled="c.ok || !liberado || salvandoId !== null"
            @click="marcar(c.item)"
          >
            <span class="m-box"><IconeMobile v-if="c.ok" nome="check" :tamanho="14" /></span>
            <span>
              {{ c.item.quantidade }}x {{ c.item.descricaoItem }}
              <small>{{ salvandoId === c.item.id ? 'Salvando...' : `${c.item.largura} × ${c.item.altura} mm` }}</small>
            </span>
          </button>
        </div>

        <p class="m-section">Etapas da obra</p>
        <div class="m-stage-grid">
          <div v-for="e in etapas" :key="e.chave" class="m-stage" :class="{ 'm-stage-wide': e.chave === 'CONCLUIDO' }">
            <div class="m-stage-head">
              <span>{{ e.titulo }}</span>
              <span v-if="fotoDaEtapa(e.chave)" class="m-badge-ok"><IconeMobile nome="check" :tamanho="11" /></span>
            </div>

            <label class="m-photo" :class="{ filled: fotoDaEtapa(e.chave) }">
              <img v-if="fotoDaEtapa(e.chave)" :src="fotoDaEtapa(e.chave) ?? ''" :alt="`Foto da etapa ${e.titulo}`" />
              <span v-else-if="salvandoEtapa === e.chave" class="m-stage-hint">Salvando...</span>
              <span v-else class="m-plus"><IconeMobile nome="plus" :tamanho="20" /></span>
              <input type="file" accept="image/*" capture="environment" :disabled="!liberado || salvandoEtapa !== null" @change="trocarFoto(e.chave, $event)" />
            </label>

            <template v-if="e.chave === 'CONCLUIDO'">
              <div class="m-stage-label" style="margin-top:10px">Concluído</div>
              <div class="m-stage-hint">Foto final após limpeza</div>
            </template>
            <template v-else>
              <button class="m-stage-btn" :disabled="!liberado" @click="abrirDescricao(e.chave)">
                <IconeMobile nome="camera" :tamanho="13" /> Descrição
              </button>
              <div v-if="editando === e.chave" class="m-desc">
                <textarea class="field" v-model="textoDescricao" placeholder="Descreva esta etapa..."></textarea>
                <button class="m-btn m-btn-blue" :disabled="salvandoEtapa !== null" @click="salvarDescricao(e.chave)">Salvar</button>
              </div>
              <div v-else-if="obra.fotosEtapa[e.chave]?.descricao" class="m-stage-hint" style="margin-top:8px">
                {{ obra.fotosEtapa[e.chave]?.descricao }}
              </div>
            </template>
          </div>
        </div>

        <div class="m-bar">
          <button v-if="obra.bloqueada" class="m-fab" type="button" aria-label="Ver pendência" @click="irPara('PendenciaOS')">
            <IconeMobile nome="headset" :tamanho="20" />
          </button>
          <p v-if="obra.bloqueada" class="m-bar-warn"><IconeMobile nome="warning" :tamanho="14" /> Resolva a ocorrência antes de finalizar</p>
          <p v-else-if="!todosOk" class="m-bar-warn" style="color:#8491a7">Conclua todos os itens do checklist para finalizar.</p>
          <button class="m-btn m-btn-blue" :disabled="!podeFinalizar" @click="irPara('FinalizacaoOS')">
            Finalizar Instalação <IconeMobile nome="check" :tamanho="16" />
          </button>
        </div>
      </template>
    </section>
  </main>
</template>

<style scoped>
.mobile-page{min-height:100vh;background:#f3f6fb;color:#17233d;padding-bottom:28px;font-family:Inter,Arial,sans-serif}
.top{background:#203f91;color:white;padding:22px 18px 30px;border-radius:0 0 24px 24px}
.topline{display:flex;align-items:center;gap:12px}
.back{border:0;background:#ffffff24;color:white;border-radius:10px;width:38px;height:38px;font-size:22px}
.top h1{font-size:18px;margin:0;font-weight:750}
.top p{font-size:12px;opacity:.8;margin:6px 0 0}
.content{max-width:560px;margin:-12px auto 0;padding:0 14px;position:relative}
.card{background:white;border:1px solid #e6ebf3;border-radius:17px;padding:16px;margin-bottom:13px;box-shadow:0 3px 12px #203f9108}
.eyebrow{font-size:10px;letter-spacing:.07em;font-weight:800;color:#77849b;text-transform:uppercase}
h2{font-size:17px;margin:7px 0 12px}
h3{font-size:13px;margin:0 0 10px}
.muted{color:#8491a7;font-size:12px;line-height:1.5}
.primary,.danger,.secondary{width:100%;border:0;border-radius:11px;padding:13px 14px;font-weight:750;font-size:13px;cursor:pointer}
.primary{background:#203f91;color:white}
.danger{background:#f04449;color:white}
.secondary{background:white;color:#203f91;border:1px solid #dce4f0;margin-top:8px}
.pill{display:inline-block;border-radius:20px;background:#e8f7f1;color:#15966d;padding:5px 9px;font-size:10px;font-weight:800}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.os-card{cursor:pointer}
.os-card:active{transform:scale(.995)}
.os-title{font-weight:750;font-size:14px;margin:7px 0}
.meta{display:flex;gap:8px;align-items:center;color:#748199;font-size:11px;margin-top:8px}
.item{display:flex;align-items:flex-start;gap:10px;padding:12px 0;border-bottom:1px solid #eef1f6}
.item:last-child{border-bottom:0;padding-bottom:0}
.check{width:19px;height:19px;accent-color:#203f91;flex:none}
.field{display:block;width:100%;border:1px solid #e2e8f1;background:#f8fafd;border-radius:11px;padding:12px;font:inherit;font-size:12px;color:#26334c;box-sizing:border-box}
textarea.field{min-height:105px;resize:vertical}
label{font-size:11px;font-weight:750;display:block;margin:12px 0 7px}
.notice{background:#fff5e4;border:1px solid #ffe3a5;color:#985600;border-radius:13px;padding:13px;font-size:12px;line-height:1.5}
.success{background:#e8f8f2;color:#168a68}
.warning{background:#fff0f0;color:#b33b42}
.step{display:flex;gap:10px;align-items:center}
.step-icon{width:34px;height:34px;border-radius:10px;background:#edf2fa;color:#203f91;display:grid;place-items:center;font-weight:800}
.actions{position:sticky;bottom:0;background:#f3f6fb;padding:12px 0 max(12px,env(safe-area-inset-bottom))}
@media(min-width:769px){.mobile-page{max-width:480px;margin:20px auto;min-height:calc(100vh - 40px);border-radius:22px;overflow:hidden;box-shadow:0 8px 35px #17233d18}.content{padding:0 16px}}
.primary:disabled,.danger:disabled,.secondary:disabled{opacity:.5;cursor:not-allowed}
.erro{background:#fff0f0;border:1px solid #ffd0d3;color:#b33b42;border-radius:13px;padding:12px;font-size:12px;line-height:1.5;margin-bottom:13px}
.pill-warn{background:#fff3dc;color:#a66a00}
.pill-gray{background:#edf1f7;color:#5d6b85}
.feedback{text-align:center;color:#8491a7;font-size:12px;padding:24px 0}
a.secondary{display:block;text-align:center;text-decoration:none;box-sizing:border-box}
</style>

