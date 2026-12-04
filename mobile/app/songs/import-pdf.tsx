import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import * as DocumentPicker from 'expo-document-picker';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CategoryPicker } from '@/components/CategoryPicker';
import SongViewer from '@/components/SongViewer';
import type { SongCategory } from '@/constants/categories';
import { Fonts, type AppPalette } from '@/constants/theme';
import { hymnalEntryToSong, type HymnalEntry, type ImportedHymn } from '@/music/hymnalImport';
import { useAuth } from '@/providers/auth';
import { saveInBatches } from '@/music/bulkSave';
import { useTheme, useThemedStyles } from '@/providers/theme';
import { apiErrorMessage } from '@/services/api';
import { isAxiosError } from 'axios';
import { BULK_BATCH_SIZE, createSongsBulk, readHymnalPdf } from '@/services/songs';
import { confirmAction, showMessage } from '@/utils/dialog';

const errorStatus = (error: unknown) => (isAxiosError(error) ? error.response?.status : undefined);

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Imports a whole hymnal from a PDF with selectable text: the API splits it
 * into hymns, the app reads each one with the same parser as the photo
 * import, the user reviews the list and everything is saved at once.
 */
export default function ImportPdfScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { isAdmin } = useAuth();

  const [fileName, setFileName] = useState<string | null>(null);
  const [entries, setEntries] = useState<HymnalEntry[]>([]);
  const [category, setCategory] = useState<SongCategory | null>('hymn');
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const hymns = useMemo<ImportedHymn[]>(
    () => entries.map((entry) => hymnalEntryToSong(entry, category)),
    [entries, category],
  );
  const selected = hymns.filter((_, index) => !excluded.has(index));
  const withWarnings = hymns.filter((hymn) => hymn.warnings.length > 0).length;
  const visible = useMemo(() => {
    const text = query.trim().toLocaleLowerCase('pt-BR');
    const all = hymns.map((hymn, index) => ({ hymn, index }));
    return text ? all.filter(({ hymn }) => hymn.song.title.toLocaleLowerCase('pt-BR').includes(text)) : all;
  }, [hymns, query]);
  const saving = progress !== null;

  const pickPdf = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];

    setReading(true);
    setEntries([]);
    setExcluded(new Set());
    setExpanded(null);
    setFileName(asset.name);
    try {
      const read = await readHymnalPdf({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
        file: asset.file ?? null,
      });
      setEntries(read);
    } catch (error) {
      setFileName(null);
      showMessage('Não foi possível ler o PDF', apiErrorMessage(error, 'Tente de novo em instantes.'));
    } finally {
      setReading(false);
    }
  };

  const toggle = (index: number) =>
    setExcluded((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const handleSave = async () => {
    const songs = selected.map((hymn) => hymn.song);
    const invalid = selected.filter((hymn) => !hymn.song.originalKey || hymn.song.structureJson.sections.length === 0);
    if (invalid.length > 0) {
      showMessage(
        'Revise antes de salvar',
        `Sem tom ou sem letra: ${invalid.map((hymn) => hymn.song.title).slice(0, 5).join(', ')}. Desmarque esses hinos para continuar.`,
      );
      return;
    }
    const confirmed = await confirmAction(
      'Salvar hinos',
      `Salvar ${plural(songs.length, 'hino', 'hinos')} no app? Os que já existem com o mesmo título são pulados.`,
      'Salvar',
    );
    if (!confirmed) return;

    setProgress({ done: 0, total: songs.length });
    try {
      const { created, skipped, failed } = await saveInBatches(songs, {
        batchSize: BULK_BATCH_SIZE,
        send: createSongsBulk,
        titleOf: (song) => song.title,
        isFatal: (error) => [401, 403].includes(errorStatus(error) ?? 0),
        onProgress: (done, total) => setProgress({ done, total }),
      });
      const summary =
        plural(created, 'hino salvo', 'hinos salvos') +
        (skipped > 0 ? `; ${plural(skipped, 'já existia e foi pulado', 'já existiam e foram pulados')}` : '');
      if (failed.length === 0) {
        showMessage('Importação concluída', `${summary}.`);
        router.back();
        return;
      }
      // Only the songs that failed stay marked, to try again.
      const failedTitles = new Set(failed.map((item) => item.title));
      setExcluded(new Set(hymns.flatMap((hymn, index) => (failedTitles.has(hymn.song.title) ? [] : [index]))));
      showMessage(
        `${plural(failed.length, 'hino não foi salvo', 'hinos não foram salvos')}`,
        `${summary}.\n\nNão salvos: ${failed.map((item) => item.title).slice(0, 8).join(', ')}` +
          `${failed.length > 8 ? '…' : ''}\n\n${apiErrorMessage(failed[0].error, 'Erro ao salvar.')}\n\n` +
          'Eles ficaram marcados na lista: toque em Salvar para tentar de novo.',
      );
    } catch (error) {
      showMessage(
        'A importação parou',
        `Toque em Salvar de novo para continuar: os que já foram salvos são pulados.\n\n${apiErrorMessage(error, 'Erro ao salvar.')}`,
      );
    } finally {
      setProgress(null);
    }
  };

  const header = (
    <View style={styles.top}>
      <View style={styles.block}>
        <Text style={styles.blockTitle}>HINÁRIO EM PDF</Text>
        <Text style={styles.help}>
          Escolha o PDF do hinário inteiro, com texto selecionável (não escaneado). Cada hino deve começar com
          um cabeçalho como &quot;120 DEPENDÊNCIA. G 3/4&quot;, com as cifras em negrito sobre a letra.
        </Text>
        <Pressable
          style={[styles.primaryButton, (reading || saving) && styles.disabled]}
          disabled={reading || saving}
          onPress={() => void pickPdf()}>
          {reading ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <MaterialIcons name="picture-as-pdf" size={20} color={colors.onPrimary} />
          )}
          <Text style={styles.primaryButtonText}>
            {reading ? 'Lendo o PDF...' : fileName ? 'Escolher outro PDF' : 'Escolher PDF'}
          </Text>
        </Pressable>
        {fileName && !reading ? <Text style={styles.fileName}>{fileName}</Text> : null}
      </View>

      {hymns.length > 0 ? (
        <>
          <Text style={styles.summary}>
            {plural(hymns.length, 'hino encontrado', 'hinos encontrados')}
            {withWarnings > 0 ? ` · ${plural(withWarnings, 'para revisar', 'para revisar')}` : ''}
          </Text>
          <Text style={styles.label}>TIPO</Text>
          <CategoryPicker value={category} onChange={setCategory} />
          <View style={styles.listTools}>
            <TextInput
              style={styles.search}
              value={query}
              onChangeText={setQuery}
              placeholder="Buscar por número ou título"
              placeholderTextColor={colors.textMuted}
            />
            <Pressable
              hitSlop={8}
              onPress={() =>
                setExcluded(excluded.size === 0 ? new Set(hymns.map((_, index) => index)) : new Set())
              }>
              <Text style={styles.smallAction}>{excluded.size === 0 ? 'Desmarcar todos' : 'Marcar todos'}</Text>
            </Pressable>
          </View>
          <Text style={styles.help}>Toque num hino para ver a cifra. Desmarque os que não quer importar.</Text>
        </>
      ) : null}
    </View>
  );

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <TopBar title="Importar hinário" onClose={() => router.back()} styles={styles} colors={colors} />
        <Text style={[styles.help, styles.padded]}>Só administradores do grupo podem importar um hinário inteiro.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <TopBar title="Importar hinário" onClose={() => router.back()} styles={styles} colors={colors} />

      <FlatList
        data={visible}
        keyExtractor={({ index }) => String(index)}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        renderItem={({ item: { hymn, index } }) => {
          const included = !excluded.has(index);
          const open = expanded === index;
          return (
            <View style={styles.row}>
              <View style={styles.rowHeader}>
                <Pressable hitSlop={10} onPress={() => toggle(index)} disabled={saving}>
                  <MaterialIcons
                    name={included ? 'check-box' : 'check-box-outline-blank'}
                    size={24}
                    color={included ? colors.primary : colors.textMuted}
                  />
                </Pressable>
                <Pressable style={styles.rowText} onPress={() => setExpanded(open ? null : index)}>
                  <Text style={[styles.rowTitle, !included && styles.excluded]} numberOfLines={1}>
                    {hymn.song.title}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {[
                      hymn.song.originalKey ? `Tom ${hymn.song.originalKey}` : null,
                      hymn.timeSignature,
                      plural(hymn.song.structureJson.sections.length, 'parte', 'partes'),
                      `pág. ${hymn.pages.join(', ')}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {hymn.warnings.length > 0 ? (
                    <Text style={styles.warning}>{hymn.warnings.join(' · ')}</Text>
                  ) : null}
                </Pressable>
                <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={24} color={colors.textMuted} />
              </View>
              {open ? (
                <View style={styles.preview}>
                  <SongViewer structureJson={hymn.song.structureJson} originalKey={hymn.song.originalKey} />
                </View>
              ) : null}
            </View>
          );
        }}
      />

      {hymns.length > 0 ? (
        <View style={styles.footer}>
          <Pressable
            style={[styles.primaryButton, (saving || selected.length === 0) && styles.disabled]}
            disabled={saving || selected.length === 0}
            onPress={() => void handleSave()}>
            {saving ? <ActivityIndicator color={colors.onPrimary} /> : null}
            <Text style={styles.primaryButtonText}>
              {progress
                ? `Salvando ${progress.done} de ${progress.total}...`
                : `Salvar ${plural(selected.length, 'hino', 'hinos')}`}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function TopBar({
  title,
  onClose,
  styles,
  colors,
}: {
  title: string;
  onClose: () => void;
  styles: ReturnType<typeof createStyles>;
  colors: AppPalette;
}) {
  return (
    <View style={styles.header}>
      <Pressable onPress={onClose} style={styles.headerIconButton}>
        <MaterialIcons name="close" size={34} color={colors.text} />
      </Pressable>
      <Text style={styles.headerTitle}>{title}</Text>
      <View style={styles.headerIconButton} />
    </View>
  );
}

const createStyles = (colors: AppPalette) =>
  StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    header: {
      height: 82,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingHorizontal: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
    },
    headerIconButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
    headerTitle: {
      flex: 1,
      textAlign: 'center',
      color: colors.primary,
      fontFamily: Fonts.serif,
      fontSize: 20,
      fontWeight: '700',
    },
    padded: { padding: 20 },
    list: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 40 },
    top: { gap: 14, marginBottom: 12 },
    block: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 18,
      backgroundColor: colors.surface,
      padding: 16,
      gap: 12,
    },
    blockTitle: {
      color: colors.text,
      fontFamily: Fonts.serif,
      fontSize: 16,
      letterSpacing: 0.8,
      fontWeight: '700',
    },
    help: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
    fileName: { color: colors.text, fontSize: 14 },
    label: {
      color: colors.text,
      fontFamily: Fonts.serif,
      fontSize: 17,
      letterSpacing: 0.8,
      fontWeight: '700',
    },
    summary: { color: colors.text, fontSize: 16, fontWeight: '600' },
    listTools: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    search: {
      flex: 1,
      height: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: 14,
      color: colors.text,
      fontSize: 15,
    },
    smallAction: { color: colors.primaryStrong, fontSize: 14, fontWeight: '600' },
    primaryButton: {
      minHeight: 54,
      borderRadius: 16,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8,
      paddingHorizontal: 16,
    },
    primaryButtonText: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
    disabled: { opacity: 0.6 },
    row: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      backgroundColor: colors.surface,
      marginBottom: 8,
      overflow: 'hidden',
    },
    rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
    rowText: { flex: 1, gap: 2 },
    rowTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
    excluded: { color: colors.textMuted, textDecorationLine: 'line-through' },
    rowMeta: { color: colors.textMuted, fontSize: 13 },
    warning: { color: colors.danger, fontSize: 13 },
    preview: { borderTopWidth: 1, borderTopColor: colors.border, maxHeight: 520 },
    footer: {
      padding: 16,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
  });
