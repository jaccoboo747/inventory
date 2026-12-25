import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { sk } from '../i18n/sk';
import { Button } from '../ui/Button';
import { EmptyState, Page } from '../ui/Page';

export function ErrorPage() {
  const error = useRouteError();
  console.error(error);
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <Page title={sk.appName}>
      <EmptyState icon="alert" title={notFound ? sk.errors.notFound : sk.errors.generic}>
        <Button variant="primary" onClick={() => window.location.reload()}>
          {sk.errors.reload}
        </Button>
      </EmptyState>
    </Page>
  );
}

export function NotFoundPage() {
  return (
    <Page title={sk.appName} back="/">
      <EmptyState icon="alert" title={sk.errors.notFound}>
        <Link to="/">{sk.errors.home}</Link>
      </EmptyState>
    </Page>
  );
}
