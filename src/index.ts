// Cliente compartilhado da API Asaas — extraído do Morux em 2026-07-24 pra
// reaproveitar entre Morux e Nortis (ambos cobram via Asaas) sem duplicar
// manutenção. Documentação: https://docs.asaas.com/
// Ambientes: https://sandbox.asaas.com (homologação) / https://www.asaas.com (produção)

export interface AsaasConfig {
  apiKey: string;
  baseUrl?: string;
  /**
   * Teto por requisição, em milissegundos. Padrão 30s.
   *
   * Sem isso o `fetch` fica preso no default do runtime (~300s no undici do
   * Node, indefinido em edge). A tolerância a falha das buscas complementares
   * protege contra *erro*, não contra *lentidão*: um `/pixQrCode` pendurado
   * segura o `criarCobranca` inteiro apesar do `.catch`, que é justamente o
   * cenário de cobrança órfã que se quer evitar.
   */
  timeoutMs?: number;
}

export type AsaasCobranca = {
  id: string;
  status: string;
  invoiceUrl: string;
  pixQrCodeUrl?: string;
  pixCopiaECola?: string;
  /** PDF do boleto registrado no banco emissor. Só quando a forma de pagamento inclui boleto. */
  boletoUrl?: string;
  /** Linha digitável de 47 dígitos, já formatada pelo Asaas. */
  linhaDigitavel?: string;
  /** Código de barras de 44 dígitos — o que a ficha de compensação desenha. */
  codigoBarras?: string;
  /** Identificação do título no banco emissor. */
  nossoNumero?: string;
  dueDate: string;
  value: number;
};

export type AsaasWebhookPayload = {
  event: string;
  payment: {
    id: string;
    externalReference?: string;
    status: string;
    value: number;
    paymentDate?: string;
    /** Preenchido quando a cobrança foi gerada por uma assinatura. */
    subscription?: string;
    /** Só vem em cobrança de cartão — últimos 4 dígitos e bandeira. */
    creditCard?: { creditCardNumber?: string; creditCardBrand?: string };
  };
};

/**
 * Eventos de cobrança que interessam a um fluxo de assinatura. A lista completa
 * é bem maior (chargeback, estorno, dunning, split) — ver
 * https://docs.asaas.com/docs/webhook-para-cobrancas
 *
 * Atenção ao par CONFIRMED/RECEIVED: `PAYMENT_CONFIRMED` significa que o
 * pagamento foi confirmado mas o saldo ainda NÃO está disponível;
 * `PAYMENT_RECEIVED` é quando o dinheiro cai. Para liberar acesso a um produto,
 * CONFIRMED já basta — esperar RECEIVED atrasa o cliente sem motivo.
 */
export type AsaasEventoCobranca =
  | "PAYMENT_CREATED"
  | "PAYMENT_CONFIRMED"
  | "PAYMENT_RECEIVED"
  | "PAYMENT_OVERDUE"
  | "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED"
  | "PAYMENT_REFUNDED"
  | "PAYMENT_CHARGEBACK_REQUESTED"
  | "PAYMENT_DELETED";

export type AsaasCiclo =
  | "WEEKLY"
  | "BIWEEKLY"
  | "MONTHLY"
  | "BIMONTHLY"
  | "QUARTERLY"
  | "SEMIANNUALLY"
  | "YEARLY";

export type AsaasBillingType = "BOLETO" | "CREDIT_CARD" | "PIX" | "UNDEFINED";

/**
 * Desconto de assinatura no Asaas — CUIDADO, a semântica não é a que a maioria
 * dos gateways usa para cupom promocional.
 *
 * Aqui o desconto vale para TODAS as cobranças do ciclo, e `dueDateLimitDays` é
 * "quantos dias antes do vencimento o desconto ainda se aplica" (desconto por
 * pontualidade), não "por quantos ciclos o cupom vale". O Asaas NÃO tem o
 * conceito de "desconto nos N primeiros ciclos".
 *
 * Para cupom que expira depois de N cobranças, o controle tem que ser seu:
 * criar a assinatura com o desconto e removê-lo via update quando a contagem de
 * cobranças pagas atingir o limite.
 * Ref: https://docs.asaas.com/reference/criar-nova-assinatura
 */
export type AsaasDesconto = {
  value: number;
  type: "FIXED" | "PERCENTAGE";
  /** 0 = desconto vale até a data de vencimento. */
  dueDateLimitDays?: number;
};

export type AsaasCartao = {
  holderName: string;
  number: string;
  /** 2 dígitos. */
  expiryMonth: string;
  /** 4 dígitos. */
  expiryYear: string;
  ccv: string;
};

export type AsaasTitularCartao = {
  name: string;
  email: string;
  cpfCnpj: string;
  postalCode: string;
  addressNumber: string;
  phone: string;
  addressComplement?: string;
  mobilePhone?: string;
};

export type AsaasTokenCartao = {
  creditCardNumber: string;
  creditCardBrand: string;
  creditCardToken: string;
};

export type AsaasAssinatura = {
  id: string;
  customer: string;
  status: "ACTIVE" | "EXPIRED" | "INACTIVE";
  billingType: AsaasBillingType;
  cycle: AsaasCiclo;
  value: number;
  nextDueDate: string;
  externalReference?: string | null;
  description?: string | null;
  deleted?: boolean;
};

/** Item de `GET /subscriptions/{id}/payments`. */
export type AsaasCobrancaResumo = {
  id: string;
  customer: string;
  value: number;
  status: string;
  dueDate: string;
  paymentDate?: string | null;
  billingType: AsaasBillingType;
  invoiceUrl?: string;
};

/**
 * Divisão automática do valor recebido entre carteiras Asaas. Calculado sobre o
 * valor LÍQUIDO da cobrança (depois das taxas do Asaas). Regra da API: a
 * carteira de quem emite a cobrança nunca entra no split — o emissor recebe
 * automaticamente o que não foi distribuído.
 * Ref: https://docs.asaas.com/docs/split-de-pagamentos
 */
export type AsaasSplit = {
  walletId: string;
  fixedValue?: number;
  percentualValue?: number;
};

export type AsaasWebhookConfig = {
  name: string;
  url: string;
  email: string;
  /** 32-255 caracteres, exigência da API. Volta no header `asaas-access-token`. */
  authToken: string;
  events: string[];
};

export type AsaasSubcontaParams = {
  name: string;
  email: string;
  cpfCnpj: string;
  mobilePhone: string;
  /** Faturamento/renda mensal em reais. Obrigatório pela API. */
  incomeValue: number;
  address: string;
  addressNumber: string;
  province: string; // bairro
  postalCode: string;
  companyType?: "MEI" | "LIMITED" | "INDIVIDUAL" | "ASSOCIATION";
  complement?: string;
  phone?: string;
  site?: string;
  /** Registrados já na criação — evita perder evento entre criar e configurar. */
  webhooks?: AsaasWebhookConfig[];
};

/**
 * Documento exigido pelo compliance do Asaas para aprovar uma subconta.
 *
 * Regra que mais importa: quando `onboardingUrl` vem preenchido, o envio TEM
 * que acontecer por aquele link — POST no endpoint de upload é rejeitado nesse
 * caso. Só documento sem `onboardingUrl` aceita envio via API.
 * Ref: https://docs.asaas.com/docs/detalhamento-do-fluxo-de-aprovacao-de-subcontas
 */
export type AsaasDocumentoPendente = {
  id: string;
  status: "NOT_SENT" | "PENDING" | "APPROVED" | "REJECTED" | "IGNORED";
  /** IDENTIFICATION | IDENTIFICATION_SELFIE | MINUTES_OF_ELECTION | CUSTOM | ... */
  type: string;
  title: string;
  description: string;
  responsible?: { name: string; type: string[] } | null;
  onboardingUrl?: string | null;
  onboardingUrlExpirationDate?: string | null;
};

export type AsaasDocumentosPendentes = {
  rejectReasons: string | null;
  data: AsaasDocumentoPendente[];
};

export type AsaasSubconta = {
  id: string;
  walletId: string;
  /**
   * Só existe nesta resposta. O Asaas nunca mais devolve essa chave em
   * nenhuma consulta — quem chama precisa persistir na hora, num cofre.
   */
  apiKey: string;
};


// ---------------------------------------------------------------------------
// Nota fiscal de serviço (NFS-e) — v0.7.0
// Ref: https://docs.asaas.com/docs/notas-fiscais
// ---------------------------------------------------------------------------

/** Impostos da nota. A API lê campo omitido como padrão (em geral nulo), não como "manter". */
export type AsaasImpostosNota = {
  retainIss: boolean;
  iss: number;
  pis: number;
  cofins: number;
  csll: number;
  inss: number;
  ir: number;
  /** Obrigatório para quem não é do Simples Nacional. */
  pisCofinsTaxStatus?: string;
  nbsCode?: string;
};

/** Quando o Asaas emite a nota de cada cobrança da assinatura. */
export type AsaasMomentoNota =
  | "ON_PAYMENT_CONFIRMATION"
  | "ON_PAYMENT_DUE_DATE"
  | "BEFORE_PAYMENT_DUE_DATE"
  | "ON_DUE_DATE_MONTH"
  | "ON_NEXT_MONTH";

export type AsaasEndereco = {
  /** CEP de rua (8 dígitos). CEP genérico de cidade não resolve o município e a nota é recusada. */
  cep: string;
  logradouro: string;
  numero: string;
  bairro: string;
  complemento?: string;
};

export type AsaasConfigNotaAssinatura = {
  /** Id da lista de serviços da prefeitura, quando ela tem lista (`listarServicosMunicipais`). */
  servicoMunicipalId?: string;
  /** Código do serviço quando a prefeitura não tem lista (ou Portal Nacional). Ex.: "1.05". */
  servicoMunicipalCodigo?: string;
  servicoMunicipalNome?: string;
  momento: AsaasMomentoNota;
  /** Só com `BEFORE_PAYMENT_DUE_DATE`: 5, 10, 15, 30 ou 60. */
  diasAntesDoVencimento?: 5 | 10 | 15 | 30 | 60;
  /** Com `ON_NEXT_MONTH`, emite só para cobrança paga. */
  somenteRecebidas?: boolean;
  deducoes?: number;
  observacoes?: string;
  impostos: AsaasImpostosNota;
};

export type AsaasNotaStatus =
  | "SCHEDULED"
  | "AUTHORIZED"
  | "PROCESSING_CANCELLATION"
  | "CANCELED"
  | "CANCELLATION_DENIED"
  | "ERROR";

export type AsaasNotaFiscal = {
  id: string;
  status: AsaasNotaStatus;
  statusDescription?: string | null;
  customer: string;
  payment?: string | null;
  number?: string | null;
  validationCode?: string | null;
  pdfUrl?: string | null;
  xmlUrl?: string | null;
  value: number;
  effectiveDate: string;
  serviceDescription?: string | null;
  externalReference?: string | null;
};

export type AsaasOpcoesMunicipais = {
  authenticationType: "CERTIFICATE" | "TOKEN" | "USER_AND_PASSWORD";
  supportsCancellation: boolean;
  usesSpecialTaxRegimes: boolean;
  usesServiceListItem: boolean;
  specialTaxRegimesList?: { label: string; value: string }[];
  municipalInscriptionHelp?: string | null;
  municipalServiceCodeHelp?: string | null;
};

export function criarClienteAsaas(config: AsaasConfig) {
  const baseUrl = config.baseUrl ?? "https://sandbox.asaas.com/api/v3";
  const timeoutMs = config.timeoutMs ?? 30_000;

  /**
   * A query fica de fora da mensagem de erro: é onde viajam CPF/CNPJ, e quem
   * loga a exceção é o consumidor (esta biblioteca não loga). Sem isso um erro
   * em `/customers?cpfCnpj=...` deposita dado pessoal no log da aplicação.
   */
  const semQuery = (path: string) => {
    const corte = path.indexOf("?");
    return corte === -1 ? path : `${path.slice(0, corte)}?…`;
  };

  async function asaasRequest(method: string, path: string, body?: unknown) {
    if (!config.apiKey) throw new Error("Asaas apiKey não configurada.");

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        access_token: config.apiKey,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Asaas ${method} ${semQuery(path)} → ${res.status}: ${text}`);
    }

    // 204 e afins não têm corpo: `res.json()` estouraria com "Unexpected end of
    // JSON input" num DELETE que na verdade deu certo.
    if (res.status === 204 || res.headers.get("content-length") === "0") return {};
    return res.json();
  }

  /** GET que devolve `null` no 404 (recurso ainda não configurado). */
  async function getOuNulo(path: string): Promise<Record<string, unknown> | null> {
    try {
      return (await asaasRequest("GET", path)) as Record<string, unknown>;
    } catch (e) {
      if (e instanceof Error && / → 404:/.test(e.message)) return null;
      throw e;
    }
  }

  const buscarConfigNota = (assinaturaId: string) => getOuNulo(`/subscriptions/${assinaturaId}/invoiceSettings`);

  const aceitaPix = (forma: AsaasBillingType) => forma === "PIX" || forma === "UNDEFINED";
  const aceitaBoleto = (forma: AsaasBillingType) => forma === "BOLETO" || forma === "UNDEFINED";

  /**
   * Monta o `AsaasCobranca` a partir do pagamento cru, buscando os dados que o
   * Asaas só entrega em endpoint separado. Cada busca é tolerante a falha
   * porque o pagamento em si já existe — ver `criarCobranca`.
   */
  async function complementos(
    pagamento: {
      id: string;
      status: string;
      invoiceUrl: string;
      dueDate: string;
      value: number;
      bankSlipUrl?: string;
    },
    forma: AsaasBillingType
  ): Promise<AsaasCobranca> {
    const [pix, boleto] = await Promise.all([
      aceitaPix(forma)
        ? asaasRequest("GET", `/payments/${pagamento.id}/pixQrCode`).catch(() => null)
        : null,
      aceitaBoleto(forma)
        ? asaasRequest("GET", `/payments/${pagamento.id}/identificationField`).catch(() => null)
        : null,
    ]);

    return {
      id: pagamento.id,
      status: pagamento.status,
      invoiceUrl: pagamento.invoiceUrl,
      pixQrCodeUrl: pix?.encodedImage ? `data:image/png;base64,${pix.encodedImage}` : undefined,
      pixCopiaECola: pix?.payload,
      boletoUrl: aceitaBoleto(forma) ? pagamento.bankSlipUrl : undefined,
      linhaDigitavel: boleto?.identificationField,
      codigoBarras: boleto?.barCode,
      nossoNumero: boleto?.nossoNumero,
      dueDate: pagamento.dueDate,
      value: pagamento.value,
    };
  }

  return {
    /**
     * O `cpfCnpj` é normalizado para só dígitos antes de buscar E antes de
     * criar. A busca do Asaas é literal: sem isso `"123.456.789-00"` não acha o
     * cliente cadastrado como `"12345678900"` e um segundo cadastro é criado
     * para a mesma pessoa — exatamente a duplicata que esta função existe para
     * evitar.
     */
    async criarOuBuscarCliente(params: {
      nome: string;
      cpfCnpj: string;
      email?: string;
      telefone?: string;
    }): Promise<string> {
      const documento = params.cpfCnpj.replace(/\D/g, "");

      const lista = await asaasRequest(
        "GET",
        `/customers?cpfCnpj=${encodeURIComponent(documento)}`
      );
      if (lista.data?.length > 0) return lista.data[0].id as string;

      const cliente = await asaasRequest("POST", "/customers", {
        name: params.nome,
        cpfCnpj: documento,
        email: params.email,
        mobilePhone: params.telefone,
        notificationDisabled: false,
      });
      return cliente.id as string;
    },

    /**
     * Grava o endereço do cliente. A emissão de nota fiscal recusa cliente sem
     * endereço completo ("Endereço do cliente incompleto") — conferido em
     * sandbox: precisa de CEP de rua, logradouro, número e bairro.
     * Ref: https://docs.asaas.com/reference/atualizar-cliente-existente
     */
    async atualizarEnderecoCliente(clienteId: string, endereco: AsaasEndereco): Promise<{ cidade: string | null; uf: string | null }> {
      const r = await asaasRequest("PUT", `/customers/${clienteId}`, {
        postalCode: endereco.cep.replace(/\D/g, ""),
        address: endereco.logradouro,
        addressNumber: endereco.numero,
        province: endereco.bairro,
        complement: endereco.complemento,
      });
      return { cidade: (r.cityName as string) ?? null, uf: (r.state as string) ?? null };
    },

    /**
     * Cria uma subconta vinculada a esta conta (que passa a ser a conta raiz).
     * Só conta PJ pode criar subconta — conta CPF recebe erro da API.
     * Ref: https://docs.asaas.com/docs/criacao-de-subcontas
     */
    async criarSubconta(params: AsaasSubcontaParams): Promise<AsaasSubconta> {
      const conta = await asaasRequest("POST", "/accounts", params);

      // A chave vem em `accessToken.apiKey` no contrato documentado, mas
      // respostas antigas trazem `apiKey` na raiz — aceita as duas.
      const apiKey: string | undefined = conta.apiKey ?? conta.accessToken?.apiKey;
      if (!apiKey) {
        throw new Error(
          `Asaas criou a subconta ${conta.id} mas não devolveu apiKey. ` +
            `Essa chave não é recuperável por consulta — use o endpoint de chaves de API da subconta.`
        );
      }

      return { id: conta.id as string, walletId: conta.walletId as string, apiKey };
    },

    /**
     * Documentos que o Asaas ainda espera para aprovar ESTA conta — precisa ser
     * chamado com a chave da própria subconta, não com a da conta raiz.
     *
     * Depois de criar a subconta, esperar pelo menos 15s antes de chamar: a
     * validação na Receita Federal roda nesse intervalo e a lista vem vazia
     * (ou incompleta) se a consulta chegar antes.
     */
    async listarDocumentosPendentes(): Promise<AsaasDocumentosPendentes> {
      const resposta = await asaasRequest("GET", "/myAccount/documents");
      return {
        rejectReasons: resposta.rejectReasons ?? null,
        data: (resposta.data ?? []) as AsaasDocumentoPendente[],
      };
    },

    /**
     * Cria uma cobrança avulsa. `formaPagamento` decide o que o pagador pode
     * usar — `UNDEFINED` deixa a mesma cobrança pagável por PIX **ou** boleto
     * (o pagador escolhe na fatura), que é o caso de quem ainda paga no banco.
     *
     * O QR do PIX e a linha digitável do boleto vêm de endpoints separados,
     * buscados aqui conforme a forma escolhida. Se um deles falhar, a cobrança
     * volta sem aquele campo em vez de estourar: o título já existe no Asaas
     * nesse ponto, e derrubar tudo deixaria uma cobrança órfã. Para recuperar
     * depois, use `buscarDadosCobranca`.
     */
    async criarCobranca(params: {
      clienteId: string;
      valor: number;
      vencimento: string; // YYYY-MM-DD
      descricao: string;
      /** Padrão PIX, por compatibilidade com `criarCobrancaPix`. */
      formaPagamento?: AsaasBillingType;
      externalReference?: string;
      split?: AsaasSplit[];
    }): Promise<AsaasCobranca> {
      const forma = params.formaPagamento ?? "PIX";

      const cobranca = await asaasRequest("POST", "/payments", {
        customer: params.clienteId,
        billingType: forma,
        value: params.valor,
        dueDate: params.vencimento,
        description: params.descricao,
        externalReference: params.externalReference,
        split: params.split?.length ? params.split : undefined,
      });

      return complementos(cobranca, forma);
    },

    /** Atalho histórico de `criarCobranca` com forma PIX — mantido para não quebrar quem já chama. */
    async criarCobrancaPix(params: {
      clienteId: string;
      valor: number;
      vencimento: string; // YYYY-MM-DD
      descricao: string;
      externalReference?: string;
      split?: AsaasSplit[];
    }): Promise<AsaasCobranca> {
      const cobranca = await asaasRequest("POST", "/payments", {
        customer: params.clienteId,
        billingType: "PIX",
        value: params.valor,
        dueDate: params.vencimento,
        description: params.descricao,
        externalReference: params.externalReference,
        split: params.split?.length ? params.split : undefined,
      });

      return complementos(cobranca, "PIX");
    },

    /**
     * Relê uma cobrança existente com tudo que a forma de pagamento dela
     * oferece — QR do PIX, linha digitável, código de barras e PDF do boleto.
     */
    async buscarDadosCobranca(paymentId: string): Promise<AsaasCobranca> {
      const pagamento = await asaasRequest("GET", `/payments/${paymentId}`);
      // Sem `billingType` na resposta, `UNDEFINED` faz buscar PIX e boleto —
      // mais seguro que cair no caso em que nenhum complemento é buscado e a
      // cobrança volta sem QR e sem linha digitável, silenciosamente.
      return complementos(pagamento, (pagamento.billingType as AsaasBillingType) ?? "UNDEFINED");
    },

    /**
     * A busca do QR é tolerante a falha, igual à de `complementos`: o título já
     * existe quando esta função roda (o fluxo de assinatura chega aqui via
     * `listarCobrancasDaAssinatura`), e estourar por causa do complemento
     * deixaria o consumidor sem a referência da cobrança. O `GET /payments/{id}`
     * continua estourando — sem ele não há o que devolver.
     */
    async buscarPixQrCode(paymentId: string): Promise<AsaasCobranca> {
      const [pagamento, pix] = await Promise.all([
        asaasRequest("GET", `/payments/${paymentId}`),
        asaasRequest("GET", `/payments/${paymentId}/pixQrCode`).catch(() => null),
      ]);

      return {
        id: pagamento.id,
        status: pagamento.status,
        invoiceUrl: pagamento.invoiceUrl,
        pixQrCodeUrl: pix?.encodedImage ? `data:image/png;base64,${pix.encodedImage}` : undefined,
        pixCopiaECola: pix?.payload,
        dueDate: pagamento.dueDate,
        value: pagamento.value,
      };
    },

    // ─── Assinaturas recorrentes ──────────────────────────────────────────────

    /**
     * Troca dados de cartão por um token reutilizável, para não guardar cartão
     * no seu banco. Se você captura o cartão na sua própria interface, HTTPS é
     * obrigatório — o Asaas bloqueia a conta para cartão caso contrário.
     * Ref: https://docs.asaas.com/reference/credit-card-tokenization
     */
    async tokenizarCartao(params: {
      clienteId: string;
      cartao: AsaasCartao;
      titular: AsaasTitularCartao;
      /** IP real do comprador. Nunca o IP do servidor — o Asaas usa em antifraude. */
      ipComprador: string;
    }): Promise<AsaasTokenCartao> {
      const r = await asaasRequest("POST", "/creditCard/tokenizeCreditCard", {
        customer: params.clienteId,
        creditCard: params.cartao,
        creditCardHolderInfo: params.titular,
        remoteIp: params.ipComprador,
      });

      return {
        creditCardNumber: r.creditCardNumber,
        creditCardBrand: r.creditCardBrand,
        creditCardToken: r.creditCardToken,
      };
    },

    /**
     * Cria uma assinatura recorrente. Diferente de gateways que exigem cadastrar
     * planos no painel, aqui valor e ciclo vão direto na chamada.
     *
     * Cartão: em caso de recusa a assinatura NÃO é persistida e a API devolve
     * 400 — ou seja, `criarAssinatura` lançar erro em cartão normalmente
     * significa transação negada, não falha de integração.
     *
     * PIX/BOLETO: a assinatura é criada e a primeira cobrança fica pendente. Use
     * `listarCobrancasDaAssinatura` + `buscarPixQrCode` para exibir o QR Code.
     *
     * Ref: https://docs.asaas.com/reference/criar-nova-assinatura
     */
    async criarAssinatura(params: {
      clienteId: string;
      valor: number;
      /** YYYY-MM-DD — vencimento da PRIMEIRA cobrança. */
      primeiroVencimento: string;
      formaPagamento: AsaasBillingType;
      /** Padrão MONTHLY. */
      ciclo?: AsaasCiclo;
      descricao?: string;
      /** Seu identificador. É por aqui que o webhook volta a apontar pro seu registro. */
      externalReference?: string;
      desconto?: AsaasDesconto;
      split?: AsaasSplit[];
      /** Preferir token a mandar cartão cru. Substitui `cartao` + `titular`. */
      cartaoToken?: string;
      cartao?: AsaasCartao;
      titular?: AsaasTitularCartao;
      /** Obrigatório quando a forma de pagamento é cartão. */
      ipComprador?: string;
      /** Encerra a assinatura após N cobranças. */
      maxPagamentos?: number;
    }): Promise<AsaasAssinatura> {
      const corpo: Record<string, unknown> = {
        customer: params.clienteId,
        billingType: params.formaPagamento,
        value: params.valor,
        nextDueDate: params.primeiroVencimento,
        cycle: params.ciclo ?? "MONTHLY",
        description: params.descricao,
        externalReference: params.externalReference,
        discount: params.desconto,
        maxPayments: params.maxPagamentos,
        split: params.split?.length ? params.split : undefined,
      };

      if (params.formaPagamento === "CREDIT_CARD") {
        if (!params.ipComprador) {
          throw new Error(
            "Asaas: ipComprador é obrigatório em assinatura por cartão (usar o IP do comprador, não o do servidor)."
          );
        }
        if (params.cartaoToken) {
          corpo.creditCardToken = params.cartaoToken;
        } else if (params.cartao && params.titular) {
          corpo.creditCard = params.cartao;
          corpo.creditCardHolderInfo = params.titular;
        } else {
          throw new Error(
            "Asaas: assinatura por cartão exige cartaoToken, ou cartao + titular."
          );
        }
        corpo.remoteIp = params.ipComprador;
      }

      return (await asaasRequest("POST", "/subscriptions", corpo)) as AsaasAssinatura;
    },

    async buscarAssinatura(assinaturaId: string): Promise<AsaasAssinatura> {
      return (await asaasRequest("GET", `/subscriptions/${assinaturaId}`)) as AsaasAssinatura;
    },

    /**
     * Cobranças geradas por uma assinatura. Serve para pegar a primeira cobrança
     * (e daí o QR Code do PIX) logo após criar, e para conferir histórico.
     * Ref: https://docs.asaas.com/reference/listar-cobrancas-de-uma-assinatura
     */
    async listarCobrancasDaAssinatura(
      assinaturaId: string,
      status?: string
    ): Promise<AsaasCobrancaResumo[]> {
      const LIMITE = 100;
      const cobrancas: AsaasCobrancaResumo[] = [];

      // Paginação: sem isto só a primeira página voltava — e sem `limit`
      // explícito o padrão da API é 10, então o histórico era truncado na
      // décima cobrança sem nenhum sinal de que faltou algo.
      //
      // `offset` é posição de ITEM, não índice de página, e avança pelo tamanho
      // da página recebida em vez de um passo fixo: se a API devolver uma página
      // curta com `hasMore`, um passo fixo pularia os itens da diferença.
      // Ref: https://docs.asaas.com/reference/listagem-e-paginacao
      for (let offset = 0; ; ) {
        const filtro = status ? `&status=${encodeURIComponent(status)}` : "";
        const r = await asaasRequest(
          "GET",
          `/subscriptions/${assinaturaId}/payments?limit=${LIMITE}&offset=${offset}${filtro}`
        );

        const pagina = (r.data ?? []) as AsaasCobrancaResumo[];
        cobrancas.push(...pagina);
        offset += pagina.length;

        if (r.hasMore !== true || pagina.length === 0) return cobrancas;
      }
    },

    /**
     * Alterações na assinatura. O uso mais comum aqui é encerrar um cupom
     * promocional: o Asaas não tem "desconto pelos N primeiros ciclos", então
     * quem controla a contagem é você — ao atingir o limite, chamar com
     * `desconto: { value: 0, type: "FIXED" }` para zerar.
     *
     * `atualizarPendentes: true` propaga a mudança para cobranças já geradas e
     * ainda não pagas; sem isso a alteração só vale da próxima em diante.
     * Ref: https://docs.asaas.com/reference/atualizar-assinatura-existente
     */
    async atualizarAssinatura(
      assinaturaId: string,
      params: {
        valor?: number;
        formaPagamento?: AsaasBillingType;
        ciclo?: AsaasCiclo;
        proximoVencimento?: string;
        descricao?: string;
        externalReference?: string;
        desconto?: AsaasDesconto;
        status?: "ACTIVE" | "INACTIVE";
        atualizarPendentes?: boolean;
      }
    ): Promise<AsaasAssinatura> {
      const corpo: Record<string, unknown> = {
        value: params.valor,
        billingType: params.formaPagamento,
        cycle: params.ciclo,
        nextDueDate: params.proximoVencimento,
        description: params.descricao,
        externalReference: params.externalReference,
        discount: params.desconto,
        status: params.status,
        updatePendingPayments: params.atualizarPendentes,
      };

      return (await asaasRequest("PUT", `/subscriptions/${assinaturaId}`, corpo)) as AsaasAssinatura;
    },

    /**
     * Remoção é DEFINITIVA: nenhuma cobrança nova é gerada e as pendentes são
     * apagadas (as já pagas ficam no histórico financeiro). Não existe
     * "reativar" — para pausar sem perder a assinatura, use
     * `atualizarAssinatura(id, { status: "INACTIVE" })`.
     * Ref: https://docs.asaas.com/reference/remover-assinatura
     */
    async cancelarAssinatura(assinaturaId: string): Promise<{ deleted: boolean; id: string }> {
      const r = await asaasRequest("DELETE", `/subscriptions/${assinaturaId}`);
      // `asaasRequest` já estourou se não foi 2xx. Chegar aqui com corpo vazio
      // (204) significa removida — só um `deleted: false` explícito desmente.
      return { deleted: r.deleted !== false, id: (r.id as string) ?? assinaturaId };
    },

    // ------------------------------------------------------------------
    // Nota fiscal (v0.7.0)
    // ------------------------------------------------------------------

    /**
     * Configuração fiscal da conta (inscrição municipal, regime, certificado),
     * ou `null` quando ainda não foi cadastrada — a API responde 404 nesse caso.
     * O cadastro em si fica no painel do Asaas: envolve certificado digital e
     * senha da prefeitura, que não devem passar pelo produto.
     */
    buscarInformacoesFiscais: () => getOuNulo("/fiscalInfo"),

    /** O que a prefeitura da conta exige para emitir (tipo de autenticação, regimes, lista de serviços). */
    async opcoesFiscaisMunicipais(): Promise<AsaasOpcoesMunicipais> {
      return (await asaasRequest("GET", "/fiscalInfo/municipalOptions")) as AsaasOpcoesMunicipais;
    },

    /**
     * Serviços da lista da prefeitura (o `id` vai em `servicoMunicipalId`). Prefeitura
     * sem lista, ou conta no Portal Nacional, responde 400: aí se usa o código.
     */
    async listarServicosMunicipais(descricao?: string): Promise<{ id: string; description: string; issTax: number }[]> {
      const filtro = descricao ? `&description=${encodeURIComponent(descricao)}` : "";
      const r = await asaasRequest("GET", `/fiscalInfo/services?limit=100${filtro}`);
      return (r.data ?? []) as { id: string; description: string; issTax: number }[];
    },

    /**
     * Liga a emissão automática de nota para todas as cobranças da assinatura.
     * Cria a configuração e, se ela já existir, atualiza — chamar de novo é seguro.
     * Ref: https://docs.asaas.com/reference/criar-configuracao-para-emissao-de-notas-fiscais
     */
    async configurarNotaFiscalDaAssinatura(
      assinaturaId: string,
      cfg: AsaasConfigNotaAssinatura
    ): Promise<Record<string, unknown>> {
      const corpo: Record<string, unknown> = {
        municipalServiceId: cfg.servicoMunicipalId,
        municipalServiceCode: cfg.servicoMunicipalId ? undefined : cfg.servicoMunicipalCodigo,
        municipalServiceName: cfg.servicoMunicipalNome,
        effectiveDatePeriod: cfg.momento,
        daysBeforeDueDate: cfg.diasAntesDoVencimento,
        receivedOnly: cfg.somenteRecebidas,
        deductions: cfg.deducoes ?? 0,
        observations: cfg.observacoes,
        taxes: cfg.impostos,
      };
      const caminho = `/subscriptions/${assinaturaId}/invoiceSettings`;
      const atual = await buscarConfigNota(assinaturaId);
      return (await asaasRequest(atual ? "PUT" : "POST", caminho, corpo)) as Record<string, unknown>;
    },

    /** Configuração de nota da assinatura, ou `null` se não houver. */
    buscarConfigNotaFiscalDaAssinatura: buscarConfigNota,

    /** Desliga a emissão automática da assinatura (notas já emitidas não mudam). */
    async removerNotaFiscalDaAssinatura(assinaturaId: string): Promise<void> {
      await asaasRequest("DELETE", `/subscriptions/${assinaturaId}/invoiceSettings`);
    },

    /**
     * Notas fiscais, com paginação até o fim. Filtre por cobrança para achar a
     * nota de uma mensalidade. Nota só vale como emitida em `AUTHORIZED` —
     * `SCHEDULED` é apenas agendada.
     * Ref: https://docs.asaas.com/reference/listar-notas-fiscais
     */
    async listarNotasFiscais(filtro: { cobrancaId?: string; status?: AsaasNotaStatus; clienteId?: string } = {}): Promise<AsaasNotaFiscal[]> {
      const q = [
        filtro.cobrancaId ? `payment=${encodeURIComponent(filtro.cobrancaId)}` : "",
        filtro.status ? `status=${filtro.status}` : "",
        filtro.clienteId ? `customer=${encodeURIComponent(filtro.clienteId)}` : "",
      ].filter(Boolean).join("&");
      const notas: AsaasNotaFiscal[] = [];
      for (let offset = 0; ; ) {
        const r = await asaasRequest("GET", `/invoices?limit=100&offset=${offset}${q ? `&${q}` : ""}`);
        const pagina = (r.data ?? []) as AsaasNotaFiscal[];
        notas.push(...pagina);
        offset += pagina.length;
        if (r.hasMore !== true || pagina.length === 0) return notas;
      }
    },
  };
}

// Checagem do token de autenticidade do webhook Asaas (header
// `asaas-access-token`) — centralizado aqui porque já foi encontrado um bug
// de segurança real no Morux onde essa checagem estava comentada.
export function verificarWebhookAsaas(
  headerToken: string | null,
  secretConfigurado: string | undefined
): boolean {
  if (!secretConfigurado || !headerToken) return false;
  return comparacaoEmTempoConstante(headerToken, secretConfigurado);
}

/**
 * Comparação que não vaza, pelo tempo de execução, quantos caracteres iniciais
 * bateram — com `===` dá pra descobrir o token byte a byte medindo a resposta.
 *
 * Implementado na mão em vez de `crypto.timingSafeEqual` porque este pacote não
 * importa nada e roda tanto em Node quanto em runtimes de edge.
 *
 * O tamanho da string ainda vaza, o que é aceitável: o token é de configuração
 * e tem tamanho fixo (o Asaas exige 32-255 caracteres).
 */
function comparacaoEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) {
    diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diferenca === 0;
}
