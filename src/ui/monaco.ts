import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { loader } from '@monaco-editor/react';

// Bundle Monaco locally (no CDN) so the editor works offline.
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

monaco.editor.defineTheme('tf-sticker', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: 'b48ea6', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'd0508a' },
    { token: 'number', foreground: '2f9e8f' },
    { token: 'string', foreground: 'c77d2e' },
    { token: 'type', foreground: '7b61c9' },
  ],
  colors: {
    'editor.background': '#fffafc',
    'editor.lineHighlightBackground': '#fdeef4',
    'editorLineNumber.foreground': '#d6a8bb',
    'editorLineNumber.activeForeground': '#a8557a',
    'editorCursor.foreground': '#d0508a',
    'editor.selectionBackground': '#f9d2e2',
  },
});

monaco.editor.defineTheme('tf-night', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '5f7cad', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'f08a4b' },
    { token: 'number', foreground: '8fe3a0' },
    { token: 'string', foreground: 'ffd479' },
    { token: 'type', foreground: '7fc8ff' },
  ],
  colors: {
    'editor.background': '#14203a',
    'editor.lineHighlightBackground': '#1b2a4a',
    'editorLineNumber.foreground': '#41587f',
    'editorLineNumber.activeForeground': '#8fe3a0',
    'editorCursor.foreground': '#8fe3a0',
    'editor.selectionBackground': '#2a4170',
  },
});

const FUNCTIONS: [string, string, string][] = [
  ['pinMode', 'pinMode(${1:pin}, ${2|OUTPUT,INPUT,INPUT_PULLUP|})', 'Configure a pin as input or output'],
  ['digitalWrite', 'digitalWrite(${1:pin}, ${2|HIGH,LOW|})', 'Set a digital pin HIGH or LOW'],
  ['digitalRead', 'digitalRead(${1:pin})', 'Read a digital pin'],
  ['analogRead', 'analogRead(${1:A0})', 'Read an analog pin (0–1023)'],
  ['analogWrite', 'analogWrite(${1:pin}, ${2:value})', 'PWM output (0–255)'],
  ['delay', 'delay(${1:ms})', 'Pause for milliseconds'],
  ['delayMicroseconds', 'delayMicroseconds(${1:us})', 'Pause for microseconds'],
  ['millis', 'millis()', 'Milliseconds since start'],
  ['micros', 'micros()', 'Microseconds since start'],
  ['tone', 'tone(${1:pin}, ${2:frequency})', 'Play a square-wave tone'],
  ['noTone', 'noTone(${1:pin})', 'Stop a tone'],
  ['map', 'map(${1:value}, ${2:fromLow}, ${3:fromHigh}, ${4:toLow}, ${5:toHigh})', 'Re-map a number between ranges'],
  ['constrain', 'constrain(${1:x}, ${2:a}, ${3:b})', 'Limit a number to a range'],
  ['pulseIn', 'pulseIn(${1:pin}, ${2|HIGH,LOW|})', 'Measure a pulse length (µs)'],
  ['attachInterrupt', 'attachInterrupt(digitalPinToInterrupt(${1:2}), ${2:isr}, ${3|RISING,FALLING,CHANGE|})', 'Attach an interrupt'],
  ['Serial.begin', 'Serial.begin(${1:9600})', 'Open the serial port'],
  ['Serial.println', 'Serial.println(${1})', 'Print a line'],
  ['Serial.print', 'Serial.print(${1})', 'Print without newline'],
  ['Serial.available', 'Serial.available()', 'Bytes waiting to be read'],
  ['Serial.read', 'Serial.read()', 'Read one byte'],
  ['Serial.readStringUntil', "Serial.readStringUntil('${1:\n}')", 'Read text until a character'],
];

monaco.languages.registerCompletionItemProvider('cpp', {
  provideCompletionItems(model, position) {
    const word = model.getWordUntilPosition(position);
    const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
    return {
      suggestions: FUNCTIONS.map(([label, insertText, documentation]) => ({
        label,
        kind: monaco.languages.CompletionItemKind.Function,
        insertText,
        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        documentation,
        range,
      })),
    };
  },
});
