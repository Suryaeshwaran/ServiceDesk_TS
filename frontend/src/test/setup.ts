import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Removes the rendered page after each test
afterEach(() => {
  cleanup()
})
