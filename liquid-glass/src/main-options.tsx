import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../styles.css'
import './popup.css'
import './pages.css'
import Options from './options'

const root = document.getElementById('app')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Options />
    </StrictMode>,
  )
}
