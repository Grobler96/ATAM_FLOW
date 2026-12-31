import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@fontsource-variable/inter';
import '@fontsource/instrument-serif/400-italic.css';
import './design/base.css';
import './design/components.css';
import './design/obsidian.css';
import './design/catalogue.css';
import './design/orders.css';
import './design/command.css';
import './design/buying.css';
import './design/ready.css';
import './design/making.css';
import './design/crew.css';
import './design/holidays.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
