import { t } from './locale.js';
import {
  basicSetup, cpp, HighlightStyle, indentUnit, syntaxHighlighting, lintGutter, setDiagnostics,
  Compartment, EditorState, EditorView, keymap, tags,
} from '../vendor/codemirror/editor.js';

const palette = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.modifier, tags.operatorKeyword], color: '#cfadf3' },
  { tag: [tags.typeName, tags.standard(tags.typeName), tags.className, tags.namespace], color: '#7ddfc8' },
  { tag: [tags.bool, tags.number, tags.atom], color: '#f6c98a' },
  { tag: [tags.string, tags.character, tags.special(tags.string)], color: '#f0b293' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#9ab394', fontStyle: 'italic' },
  { tag: [tags.function(tags.definition(tags.variableName)), tags.function(tags.variableName)], color: '#a8c9ff' },
  { tag: [tags.meta, tags.processingInstruction], color: '#c7ace5' },
]);

const theme = EditorView.theme({
  '&': { height: 'clamp(285px, 43vh, 465px)', backgroundColor: '#0d1721', color: '#e1ecf5' },
  '&.cm-focused': { outline: '2px solid #70dbe7', outlineOffset: '-2px' },
  '.cm-scroller': {
    overflow: 'auto', fontSize: '13px', lineHeight: '1.6',
    fontFamily: 'var(--mono)',
  },
  '.cm-content': { padding: '12px 0', caretColor: '#8de8ec' },
  '.cm-line': { padding: '0 12px' },
  '.cm-gutters': { backgroundColor: '#101c27', color: '#92a7b9', borderRight: '1px solid #283c4c' },
  '.cm-activeLineGutter, .cm-activeLine': { backgroundColor: '#192a37' },
  '.cm-activeLineGutter': { color: '#e7f2f7' },
  '.cm-cursor': { borderLeftColor: '#a7f4f4' },
  '.cm-panels, .cm-tooltip': { backgroundColor: '#172732', color: '#e1ecf5', borderColor: '#3e596b' },
  '.cm-panel button, .cm-panel input': { color: '#edf4fa', backgroundColor: '#111f2a', borderColor: '#496273' },
  '.cm-diagnostic': { fontSize: '12px' },
}, { dark: true });

function offset(doc, line, byteColumn) {
  const row = doc.line(Math.min(doc.lines, line));
  // Clang reports UTF-8 bytes. CodeMirror offsets are UTF-16 code units.
  let bytes = 0, chars = 0;
  for (const character of row.text) {
    if (bytes >= byteColumn - 1) break;
    bytes += new TextEncoder().encode(character).length;
    chars += character.length;
  }
  return row.from + chars;
}

export function codeEditor(parent, { text, readOnly, onChange, onRun }) {
  const readOnlyMode = new Compartment();
  const editing = value => [EditorState.readOnly.of(value), EditorView.editable.of(!value)];
  let writing = false;
  function makeState(doc, locked) {
    return EditorState.create({
      doc,
      extensions: [
        keymap.of([{ key: 'Mod-Enter', run: () => { onRun(); return true; } }]),
        basicSetup,
        cpp(),
        syntaxHighlighting(palette),
        theme,
        lintGutter(),
        indentUnit.of('    '),
        EditorState.tabSize.of(4),
        readOnlyMode.of(editing(locked)),
        EditorView.contentAttributes.of({
          'aria-label': t('Kod sterownika C', 'C controller code'), 'aria-describedby': 'editor-shortcut',
          spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off',
        }),
        EditorView.updateListener.of(update => {
          if (update.docChanged && !writing) onChange(update.state.doc.toString());
        }),
      ],
    });
  }

  let locked = readOnly;
  const view = new EditorView({ state: makeState(text, locked), parent });
  view.scrollDOM.tabIndex = 0;
  view.scrollDOM.setAttribute('role', 'region');
  view.scrollDOM.setAttribute('aria-label', t('Przewijanie edytora C', 'Scroll C editor'));
  return {
    setText(value, resetHistory = false) {
      writing = true;
      if (resetHistory) view.setState(makeState(value, locked));
      else if (value !== view.state.doc.toString()) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
      }
      writing = false;
    },
    setReadOnly(value) {
      locked = value;
      view.dispatch({ effects: readOnlyMode.reconfigure(editing(value)) });
    },
    showDiagnostics(problems) {
      const doc = view.state.doc;
      view.dispatch(setDiagnostics(view.state, problems.filter(problem => problem.line <= doc.lines).map(problem => {
        const from = offset(doc, problem.line, problem.column);
        return {
          from, to: Math.min(doc.line(problem.line).to, from + 1),
          severity: problem.severity, message: problem.message,
        };
      })));
    },
    jumpTo(problem) {
      const position = offset(view.state.doc, problem.line, problem.column);
      view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
      view.focus();
    },
  };
}
