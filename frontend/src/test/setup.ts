import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Removes the rendered page after each test
afterEach(() => {
  cleanup()
})

// jsdom does not implement these browser APIs, which Radix Select needs
// to open its dropdown. Stubs only; they do nothing.
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}
