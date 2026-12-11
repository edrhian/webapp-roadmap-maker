import { SOURCE } from './capture'; // first: see capture.ts
import { createRoot } from 'react-dom/client';
import { applyTheme, readTheme } from '../ui/theme';
import { ViewerApp } from './ViewerApp';
import '../styles.css';

applyTheme(readTheme());
createRoot(document.getElementById('root')!).render(<ViewerApp source={SOURCE} />);
