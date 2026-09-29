import type { ProcessingError } from '@juwa/shared';

// Fixed application-owned messages only: never forward SDK error bodies.
export function publicProcessingMessage(error: ProcessingError): string {
  switch (error.code) {
    case 'OCR_RATE_LIMITED':
      return 'Mistral limite les requêtes pendant la lecture du PDF (HTTP 429). Vérifiez les limites et le quota du projet Mistral associé à la clé serveur avant de réessayer.';
    case 'LLM_RATE_LIMITED':
      return 'Mistral limite les requêtes pendant l’extraction des champs (HTTP 429). Vérifiez les limites et le quota du projet Mistral associé à la clé serveur avant de réessayer.';
    case 'OCR_NETWORK_ERROR':
    case 'LLM_NETWORK_ERROR':
      return 'Le serveur ne parvient pas à joindre Mistral ou la connexion a expiré. Vérifiez la connexion réseau du serveur, le proxy ou le pare-feu.';
    case 'MISSING_API_KEY':
      return 'La clé MISTRAL_API_KEY est absente de la configuration serveur. Renseignez-la dans .env puis redémarrez le backend.';
    case 'OCR_API_ERROR':
    case 'LLM_API_ERROR':
      return error.retryable
        ? 'Mistral rencontre une erreur temporaire ou un délai dépassé. Réessayez plus tard.'
        : 'Mistral a refusé la demande. Vérifiez la clé serveur et les droits du projet pour OCR et extraction.';
    case 'INVALID_FILE_TYPE':
    case 'FILE_READ_ERROR':
    case 'FILE_NOT_FOUND':
      return 'Le serveur ne peut pas lire ce PDF. Vérifiez le fichier puis envoyez-le à nouveau.';
    default:
      return 'Impossible de traiter ce PDF. Vérifiez le document et la configuration serveur.';
  }
}
