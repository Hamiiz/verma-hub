import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, Card } from './components';
import './styles/tokens.css';
import './styles/global.css';
import './styles/layout.css';
import './styles/components.css';

function Placeholder() {
  return (
    <main>
      <Card>
        <h1>Verma Hub</h1>
        <p>Mini App foundation loading.</p>
        <Button variant="primary">Continue</Button>
      </Card>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
createRoot(root).render(
  <StrictMode>
    <Placeholder />
  </StrictMode>,
);
