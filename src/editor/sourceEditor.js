import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';

export class SourceEditorController {
  constructor({ mountEl, showLineNumbers = true, onChange }) {
    this.mountEl = mountEl;
    this.onChange = onChange;
    this.isProgrammatic = false;
    this.lineNumbersCompartment = new Compartment();
    this.editableCompartment = new Compartment();

    const customTheme = EditorView.theme({
      '&': {
        height: '100%',
        backgroundColor: 'transparent',
        color: 'var(--text-color)',
        fontSize: 'var(--editor-font-size, 16px)'
      },
      '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
        lineHeight: '1.75',
        padding: '32px max(48px, calc((100% - 860px) / 2)) 120px'
      },
      '.cm-gutters': {
        backgroundColor: 'transparent',
        color: 'var(--text-muted)',
        border: 'none',
        paddingRight: '12px'
      },
      '.cm-activeLine': {
        backgroundColor: 'var(--active-line-bg)'
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'transparent',
        color: 'var(--accent-color)',
        fontWeight: '600'
      },
      '&.cm-focused .cm-cursor': {
        borderLeftColor: 'var(--accent-color)',
        borderLeftWidth: '2px'
      },
      '&.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: 'var(--selection-bg)'
      }
    });

    const state = EditorState.create({
      doc: '',
      extensions: [
        this.lineNumbersCompartment.of(showLineNumbers ? lineNumbers() : []),
        this.editableCompartment.of(EditorView.editable.of(true)),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        history(),
        bracketMatching(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        markdown(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        customTheme,
        keymap.of([
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !this.isProgrammatic) {
            if (this.onChange) this.onChange(this.getValue());
          }
        })
      ]
    });

    this.view = new EditorView({
      state,
      parent: mountEl
    });
  }

  setValue(text = '') {
    this.isProgrammatic = true;
    try {
      this.view.dispatch({
        changes: {
          from: 0,
          to: this.view.state.doc.length,
          insert: text
        }
      });
    } finally {
      this.isProgrammatic = false;
    }
  }

  getValue() {
    return this.view.state.doc.toString();
  }

  setLineNumbers(enabled) {
    this.view.dispatch({
      effects: this.lineNumbersCompartment.reconfigure(enabled ? lineNumbers() : [])
    });
  }

  setEditable(editable) {
    this.view.dispatch({
      effects: this.editableCompartment.reconfigure(EditorView.editable.of(editable))
    });
  }

  focus() {
    this.view.focus();
  }

  scrollToLine(lineNumber) {
    const totalLines = this.view.state.doc.lines;
    const clamped = Math.min(Math.max(1, lineNumber), totalLines);
    const line = this.view.state.doc.line(clamped);
    this.view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' })
    });
    this.view.focus();
  }
}
