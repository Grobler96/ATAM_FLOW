import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Tablet } from './Tablet';
import { UpdateWatcher } from '../components/UpdateWatcher';
import '../design/base.css';
import '../design/components.css';
import '../design/buying.css';
import '../design/ready.css';
import './tablet.css';

createRoot(document.getElementById('root')!).render(<StrictMode><Tablet /><UpdateWatcher /></StrictMode>);
