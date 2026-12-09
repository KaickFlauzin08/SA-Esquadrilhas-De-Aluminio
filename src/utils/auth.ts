import { ref } from 'vue'

export interface UsuarioLogado {
  id: number
  nome: string
  email: string
  numero?: string
  roles: string
}

const TOKEN_KEY = 'sa_esquadrilhas_token'
const USER_KEY = 'sa_esquadrilhas_usuario'

function lerTokenSalvo(): string | null {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY)
}

function lerUsuarioSalvo(): UsuarioLogado | null {
  const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as UsuarioLogado
  } catch {
    return null
  }
}

// Inicializa já lendo o que estava salvo no navegador (sobrevive ao F5)
let tokenMemoria: string | null = lerTokenSalvo()
// "ref" faz as telas atualizarem sozinhas quando o perfil muda (nome no topo, por exemplo)
const usuarioMemoria = ref<UsuarioLogado | null>(lerUsuarioSalvo())

export function setSessao(token: string, usuario: UsuarioLogado, lembrar = true): void {
  tokenMemoria = token
  usuarioMemoria.value = usuario

  // Limpa ambos antes de salvar para evitar conflito
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  sessionStorage.removeItem(TOKEN_KEY)
  sessionStorage.removeItem(USER_KEY)

  const storage = lembrar ? localStorage : sessionStorage
  storage.setItem(TOKEN_KEY, token)
  storage.setItem(USER_KEY, JSON.stringify(usuario))
}

// Atualiza só alguns campos do usuário logado (usado ao editar o perfil)
export function atualizarUsuario(dados: Partial<UsuarioLogado>): void {
  if (!usuarioMemoria.value) return
  usuarioMemoria.value = { ...usuarioMemoria.value, ...dados }

  if (localStorage.getItem(TOKEN_KEY)) {
    localStorage.setItem(USER_KEY, JSON.stringify(usuarioMemoria.value))
  } else if (sessionStorage.getItem(TOKEN_KEY)) {
    sessionStorage.setItem(USER_KEY, JSON.stringify(usuarioMemoria.value))
  }
}

export function getToken(): string | null {
  if (!tokenMemoria) {
    tokenMemoria = lerTokenSalvo()
  }
  return tokenMemoria
}

export function getUsuario(): UsuarioLogado | null {
  if (!usuarioMemoria.value) {
    usuarioMemoria.value = lerUsuarioSalvo()
  }
  return usuarioMemoria.value
}

export function isAutenticado(): boolean {
  const token = getToken()
  return Boolean(token && token.trim().length > 0)
}

export function getRole(): string | null {
  return usuarioMemoria.value?.roles?.trim().toUpperCase() || 'TECNICO_CAMPO'
}

export function isGestor(): boolean {
  return getRole() === 'GESTOR'
}

export function logout(): void {
  tokenMemoria = null
  usuarioMemoria.value = null
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  sessionStorage.removeItem(TOKEN_KEY)
  sessionStorage.removeItem(USER_KEY)
}