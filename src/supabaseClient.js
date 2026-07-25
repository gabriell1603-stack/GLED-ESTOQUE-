import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  // eslint-disable-next-line no-console
  console.error(
    '[G LED] Variáveis de ambiente do Supabase não configuradas. ' +
    'Crie um arquivo .env com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY ' +
    '(veja .env.example).'
  );
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/**
 * Camada de persistência do app.
 * Substitui a antiga API window.storage (exclusiva do Claude) por
 * uma tabela genérica chave/valor no Postgres (Supabase).
 *
 * Tabela: app_data (key text primary key, value jsonb, updated_at timestamptz)
 *
 * Mantém exatamente a mesma semântica que o app já usava:
 * - getData(key)          -> valor (objeto/array já parseado) ou null
 * - setData(key, value)   -> grava o valor inteiro (upsert)
 */
export async function getData(key) {
  const { data, error } = await supabase
    .from('app_data')
    .select('value')
    .eq('key', key)
    .maybeSingle();

  if (error) {
    console.error(`[G LED] Erro ao carregar "${key}":`, error.message);
    throw error;
  }
  return data ? data.value : null;
}

export async function setData(key, value) {
  const { error } = await supabase
    .from('app_data')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });

  if (error) {
    console.error(`[G LED] Erro ao salvar "${key}":`, error.message);
    throw error;
  }
}
