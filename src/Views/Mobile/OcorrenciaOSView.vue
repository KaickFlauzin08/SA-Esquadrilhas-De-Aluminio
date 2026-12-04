<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import IconeMobile from '../../Components/IconeMobile.vue'
import './mobile.css'
import { criarOcorrencia, lerFoto } from '../../services/api'

const router = useRouter()
const route = useRoute()
const id = Number(route.params.id)

// "api" é o valor que a API e o painel web já usam (MATERIAL, TECNICA, EMBARGO, CLIENTE)
const tipos = [
  { chave: 'material', api: 'MATERIAL', rotulo: 'Material com defeito', gravidade: 'MEDIA' },
  { chave: 'medida', api: 'TECNICA', rotulo: 'Erro de medida', gravidade: 'MEDIA' },
  { chave: 'atraso', api: 'MATERIAL', rotulo: 'Atraso na entrega', gravidade: 'MEDIA' },
  { chave: 'embargo', api: 'EMBARGO', rotulo: 'Obra embargada / sem acesso', gravidade: 'ALTA' },
]

const tipoSelecionado = ref('material')
const descricao = ref('')
const foto = ref<string | null>(null)
const salvando = ref(false)
const erro = ref('')

async function selecionarFoto(evento: Event) {
  const input = evento.target as HTMLInputElement
  const arquivo = input.files?.[0]
  input.value = ''
  if (!arquivo) return
  erro.value = ''
  try {
    foto.value = await lerFoto(arquivo)
  } catch (e) {
    erro.value = e instanceof Error ? e.message : 'Não foi possível ler a foto.'
  }
}

async function salvar() {
  erro.value = ''
  const tipo = tipos.find((t) => t.chave === tipoSelecionado.value)
  if (!tipo) return
  if (!descricao.value.trim()) {
    erro.value = 'Descreva o problema encontrado.'
    return
  }

  salvando.value = true
  try {
    // Toda ocorrência aberta impede a finalização da obra até ser resolvida
    await criarOcorrencia({
      projetoId: id,
      titulo: tipo.rotulo,
      tipo: tipo.api,
      severidade: tipo.gravidade,
      descricao: descricao.value.trim(),
      fotoUrl: foto.value,
      bloqueiaObra: true,
    })
    router.replace({ name: 'PendenciaOS', params: { id } })
  } catch (e) {
    erro.value = e instanceof Error ? e.message : 'Não foi possível salvar a ocorrência.'
  } finally {
    salvando.value = false
  }
}
</script>

<template>
  <main class="mobile-page">
    <header class="top">
      <div class="topline">
        <button class="back" type="button" aria-label="Voltar" @click="router.back()">‹</button>
        <div>
          <h1>Registro de Ocorrência</h1>
          <p>OS #{{ id }} · Relato de problema</p>
        </div>
      </div>
    </header>
    <section class="content">
      <div class="card">
        <div class="m-head"><p class="m-title">Tipo de ocorrência</p><span class="m-tag m-tag-red">Obrigatório</span></div>
        <button
          v-for="t in tipos"
          :key="t.chave"
          type="button"
          role="radio"
          class="m-radio"
          :class="{ on: tipoSelecionado === t.chave }"
          :aria-checked="tipoSelecionado === t.chave"
          @click="tipoSelecionado = t.chave"
        >
          <span>{{ t.rotulo }}</span>
          <span class="m-dot"><IconeMobile v-if="tipoSelecionado === t.chave" nome="check" :tamanho="13" /></span>
        </button>
      </div>

      <div class="card">
        <div class="m-head"><p class="m-title">Descrição do problema</p></div>
        <textarea class="field" v-model="descricao" placeholder="Descreva detalhadamente o ocorrido..."></textarea>
      </div>

      <div class="card">
        <div class="m-head"><p class="m-title">Evidências (foto)</p></div>
        <div class="m-evid">
          <div v-if="foto" class="m-thumb">
            <img :src="foto" alt="Foto da ocorrência" />
            <button class="m-remove" type="button" aria-label="Remover foto" @click="foto = null"><IconeMobile nome="x" :tamanho="12" /></button>
          </div>
          <label v-else class="m-add">
            <span class="m-add-icon"><IconeMobile nome="plus" :tamanho="16" /></span>
            ADICIONAR
            <input type="file" accept="image/*" capture="environment" @change="selecionarFoto" />
          </label>
        </div>
        <p class="m-sub" style="margin:10px 0 0;font-style:italic">Mínimo 1 foto comprobatória recomendada.</p>
      </div>

      <div class="m-alert">
        <IconeMobile nome="warning" :tamanho="18" />
        <div>
          <strong>Aviso importante</strong>
          Você não poderá finalizar a obra enquanto esta ocorrência estiver ativa.
        </div>
      </div>

      <div v-if="erro" class="erro" style="margin-top:13px">{{ erro }}</div>

      <div class="m-bar">
        <button class="m-btn m-btn-red" :disabled="salvando" @click="salvar">
          {{ salvando ? 'Salvando...' : 'Salvar Ocorrência' }} <IconeMobile v-if="!salvando" nome="check" :tamanho="16" />
        </button>
      </div>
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

