// Only the website loads the existing pinned local-file parser. The offline single-HTML
// demo does not load CDN readers; no file bytes are transmitted by this initializer.
import { readVocabularyFile } from '../modules/vocab-file-readers.js?v=048893593b';
globalThis.platformVocabularyFileReader = readVocabularyFile;
