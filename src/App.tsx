import React from 'react';
import { Container } from '@mui/material';
import Link from '@mui/material/Link';

function App() {
  return (
    <Container>
      <h1>Edutube</h1>
      <p>learn while you watch</p>
      <Link href="https://www.youtube.com">
        <a href="#">Watch YouTube</a>
      </Link>
    </Container>
  );
}
export default App;
