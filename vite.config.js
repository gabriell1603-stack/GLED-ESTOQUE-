import { defineConfig } from 'vite';

export default defineConfig({
  // Projeto simples de página única (index.html na raiz).
  // As variáveis de ambiente que começam com VITE_ (ex: VITE_SUPABASE_URL)
  // são automaticamente expostas ao código do navegador via import.meta.env.
  build: {
    outDir: 'dist'
  }
});
