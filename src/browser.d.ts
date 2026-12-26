// What Chrome has and TypeScript doesn't know
interface KeyboardLayoutMap { get(code: string): string | undefined }
interface Navigator { keyboard?: { getLayoutMap(): Promise<KeyboardLayoutMap> } }
