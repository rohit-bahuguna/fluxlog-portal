import { render } from 'preact'
import './index.css'
import { App } from './app.tsx'
import { FilterProvider } from './context/FilterContext'

render(
  <FilterProvider>
    <App />
  </FilterProvider>,
  document.getElementById('app')!
)
