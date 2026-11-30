declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent
  export default component
}

declare module '*.css' {}

declare module '*.mp3?inline' {
  const dataUrl: string
  export default dataUrl
}
