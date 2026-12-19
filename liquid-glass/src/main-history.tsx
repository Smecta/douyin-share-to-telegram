import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../styles.css'
import './popup.css'
import './pages.css'
import History from './history'

const root = document.getElementById('app')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <History />
    </StrictMode>,
  )
}
