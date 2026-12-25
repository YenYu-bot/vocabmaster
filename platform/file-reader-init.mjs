// Only the website loads the existing pinned local-file parser. The offline single-HTML
// demo does not load CDN readers; no file bytes are transmitted by this initializer.
import * as readers from '../modules/vocab-file-readers.js?v=659d3352c5';
globalThis.platformVocabularyFileReader = readers.readVocabularyFile;
globalThis.platformGrammarFileReader = readers.readGrammarWordText;
