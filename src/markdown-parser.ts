import { Marked, marked, type MarkedExtension } from 'marked'

const htmlTagGuard: MarkedExtension = {
  tokenizer: {
    tag(source) {
      if (!/^<\/?[a-z]/i.test(source)) return false
      // Within a normal tag, another '<' is only legal in a quoted attribute.
      // Stop at an impossible opening so Marked does not scan the same suffix
      // once for every incomplete tag.
      let quote = ''
      for (let index = 1; index < source.length; index++) {
        const character = source[index]
        if (quote) {
          if (character === quote) quote = ''
        } else if (character === '<') return undefined
        else if (character === '>') return false
        else if (character === '"' || character === "'") quote = character
      }
      return undefined
    },
  },
}

export function createMarkdownParser() {
  // Tiptap registers custom tokens in the supplied Marked instance. Keep those
  // registrations local to the editor, including editors created for print.
  const instance = new Marked(htmlTagGuard)
  const parse = instance.parse as typeof marked
  const setOptions: typeof marked.setOptions = options => { instance.setOptions(options); return parse }
  Object.assign(parse, {
    parse,
    parseInline: instance.parseInline,
    Lexer: instance.Lexer,
    lexer: instance.lexer.bind(instance),
    Parser: instance.Parser,
    parser: instance.parser.bind(instance),
    Renderer: instance.Renderer,
    TextRenderer: instance.TextRenderer,
    Tokenizer: instance.Tokenizer,
    Hooks: instance.Hooks,
    walkTokens: instance.walkTokens.bind(instance),
    getDefaults: marked.getDefaults,
    setOptions,
    options: setOptions,
    use: (...extensions: MarkedExtension[]) => { instance.use(...extensions); return parse },
  })
  Object.defineProperty(parse, 'defaults', { get: () => instance.defaults })
  return parse
}
