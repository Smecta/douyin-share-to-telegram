import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '../styles.css'
import './popup.css'
import Popup from './popup'

const root = document.getElementById('app')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Popup />
    </StrictMode>,
  )
}
