import type { Messages } from './types';

export const en: Messages = {
  meta: { languageName: 'English' },
  app: {
    name: 'NGG Simulation Studio',
    tagline: 'AI-powered conversation simulations for workplace learning',
    skipToContent: 'Skip to main content',
    mainNavigation: 'Main navigation',
    openMenu: 'Open menu',
    closeMenu: 'Close menu',
    menuTitle: 'Menu',
    footer: 'Version {version} · Phase 1: Foundation',
    footerData: 'All scenarios in this environment are fictional.',
  },
  language: {
    switchLabel: 'Switch language',
    switchTo: 'עברית',
  },
  nav: {
    groups: {
      overview: 'Overview',
      create: 'Creator workspace',
      deliver: 'Delivery and learning',
      manage: 'Administration',
    },
    items: {
      dashboard: 'Dashboard',
      simulations: 'Simulations',
      agents: 'Agent builder',
      knowledge: 'Knowledge base',
      workshops: 'Workshops',
      analytics: 'Analytics',
      organization: 'Organisation and access',
      system: 'System and usage',
    },
  },
  availability: {
    available: 'Available',
    partial: 'Partly available',
    demo: 'Available in demo',
    planned: 'Phase {phase}',
  },
  demoBanner: {
    title: 'Demo mode',
    body: 'Replies and evaluations come from a deterministic simulated engine, not an AI model, and use fictional scenarios only.',
    link: 'System status details',
  },
  api: {
    connected: 'Server connected',
    checking: 'Checking server connection…',
    offline: 'Server unavailable',
    offlineDetail: 'The API server cannot be reached. Locally, start it with npm run dev.',
    retry: 'Try again',
  },
  errors: {
    network_error: 'The server cannot be reached. Check that it is running and try again.',
    invalid_response: 'The server returned an unexpected response.',
    bad_request: 'The request is not valid.',
    validation_failed: 'Some of the submitted data is not valid.',
    not_found: 'The requested item was not found.',
    payload_too_large: 'The message is too long.',
    forbidden: 'You do not have permission for this action.',
    rate_limited: 'Too many requests. Please wait a moment and try again.',
    ai_unavailable: 'The AI service is temporarily unavailable. Please try again in a few minutes.',
    not_implemented: 'This capability is not available in this version yet.',
    internal_error: 'An unexpected error occurred.',
    reference: 'Support reference: {id}',
  },
  common: {
    loading: 'Loading…',
    minutes: '{count} min',
    retry: 'Try again',
    yes: 'Yes',
    no: 'No',
  },
  dashboard: {
    title: 'Dashboard',
    welcome: 'Welcome to NGG Simulation Studio',
    intro:
      'A platform for creating, testing, publishing and distributing conversation simulations for workplace learning, without writing code.',
    demoTitle: 'Try a demo simulation',
    demoBody:
      'A managerial feedback conversation with a simulated character and a structured evaluation at the end. Shows the full workflow end to end.',
    demoAction: 'Go to simulations',
    modulesTitle: 'Platform modules',
    modulesIntro:
      'Development status of each module. Planned modules will be enabled in stages according to the roadmap.',
    modules: {
      creator: {
        title: 'Creator workspace',
        description: 'Manage simulations, versions and templates in one place.',
      },
      organization: {
        title: 'Organisation and access',
        description: 'Organisations, teams, roles and full separation between clients.',
      },
      agentBuilder: {
        title: 'No-code agent builder',
        description: 'Define characters, scenarios and rubrics in a visual editor.',
      },
      knowledge: {
        title: 'Knowledge base',
        description: 'Background documents that characters and the evaluator rely on.',
      },
      gateway: {
        title: 'AI gateway',
        description:
          'Routing across free-tier providers with automatic fallback and quota control.',
      },
      roleplay: {
        title: 'Role-play engine',
        description: 'Dynamic characters that respond to how the conversation is handled.',
      },
      evaluation: {
        title: 'Independent evaluation engine',
        description:
          'Assessment separate from the character, against a defined rubric, with evidence.',
      },
      publishing: {
        title: 'Simulation publishing',
        description: 'Secure learner links and management of published versions.',
      },
      workshops: {
        title: 'Workshop orchestration',
        description: 'Run simulations for many learners at once, with live monitoring.',
      },
      analytics: {
        title: 'Learning analytics',
        description: 'Performance trends, skill gaps and organisational reports.',
      },
      voice: {
        title: 'Voice interaction',
        description: 'Speak and listen in the browser as an alternative to typing.',
      },
      administration: {
        title: 'Administration and usage',
        description: 'System status, AI providers and usage monitoring.',
      },
    },
  },
  categories: {
    'managerial-feedback': 'Managerial feedback',
    leadership: 'Leadership',
    'customer-service': 'Customer service',
    sales: 'Sales',
    'conflict-management': 'Conflict management',
    interview: 'Interviews',
    onboarding: 'Onboarding',
    other: 'Other',
  },
  simulations: {
    title: 'Simulations',
    intro: 'Demo simulations available now. Creating and editing simulations arrives in Phase 4.',
    create: 'New simulation',
    createUnavailable: 'Creating simulations will be available in Phase 4.',
    start: 'Start simulation',
    empty: 'No simulations available.',
    duration: 'Estimated time: {minutes}',
  },
  player: {
    back: 'Back to simulations',
    briefing: 'Briefing',
    learnerRole: 'Your role',
    objectives: 'Conversation objectives',
    criteria: 'Evaluation criteria',
    conversationWith: 'Conversation with {name}',
    simulatedBadge: 'Simulated replies',
    simulatedDetail:
      'In demo mode the character answers from a fixed script, based on how the conversation is handled. No language model is involved.',
    learnerLabel: 'Me',
    messageLabel: 'Message',
    messagePlaceholder: 'Write a message…',
    send: 'Send',
    sending: 'Sending…',
    characterCount: '{count} of {max} characters',
    keyboardHint: 'Enter to send, Shift+Enter for a new line',
    turnsRemaining: 'Turns remaining: {count}',
    stance: 'Character stance',
    stanceNote: 'Shown for demo purposes',
    stances: {
      defensive: 'Defensive',
      guarded: 'Guarded',
      neutral: 'Neutral',
      open: 'Open',
      engaged: 'Engaged',
    },
    limitReached:
      'The conversation has reached its turn limit. You can finish and get an evaluation.',
    evaluate: 'Finish and evaluate',
    evaluating: 'Preparing evaluation…',
    evaluateHint: 'Evaluation is available after at least one message.',
    restart: 'Start over',
    newReply: 'New reply from {name}: {text}',
  },
  evaluation: {
    title: 'Conversation evaluation',
    simulatedNotice:
      'Simulated evaluation: produced by a deterministic rules engine, not a language model, to demonstrate the feedback structure only.',
    overall: 'Overall score',
    passingScore: 'Target score: {score}',
    passed: 'Meets target',
    notPassed: 'Below target',
    summary: 'Summary',
    strengths: 'Strengths',
    improvements: 'Areas to improve',
    evidence: 'Evidence',
    suggestion: 'Suggestion',
    scoreOutOf: '{score} out of 100',
  },
  system: {
    title: 'System and usage',
    intro:
      'Server status, operating mode and AI providers. Keys and secrets are never shown here or sent to the browser.',
    statusTitle: 'Server status',
    connection: 'Server connection',
    version: 'Server version',
    mode: 'Operating mode',
    environment: 'Environment',
    demoRoutes: 'Demo routes',
    enabled: 'On',
    disabled: 'Off',
    providersTitle: 'AI providers',
    providersIntro:
      'The gateway uses free tiers only. Every external provider is currently approved for fictional content only, pending a data-protection review.',
    providersCaption: 'AI providers and their status',
    columns: {
      provider: 'Provider',
      kind: 'Type',
      implemented: 'Built',
      configured: 'Configured',
      enabled: 'Enabled',
      dataClasses: 'Approved data classes',
    },
    providers: {
      mock: 'Simulated engine (deterministic)',
      gemini: 'Google Gemini',
      groq: 'Groq',
      'workers-ai': 'Cloudflare Workers AI',
      openrouter: 'OpenRouter (free models)',
      ollama: 'Ollama (self-hosted)',
    },
    kinds: {
      'deterministic-mock': 'Simulated',
      'cloud-free-tier': 'Cloud, free tier',
      'self-hosted': 'Self-hosted',
    },
    dataClasses: {
      fictional: 'Fictional',
      internal: 'Internal',
      personal: 'Personal',
    },
    modes: { demo: 'Demo', live: 'Live' },
    environments: { development: 'Development', preview: 'Preview', production: 'Production' },
    zeroCostTitle: 'Zero-cost policy',
    zeroCostBody:
      'The gateway cannot register a paid provider. A provider that reports an exhausted quota is paused until the quota resets; quotas are never worked around.',
  },
  placeholder: {
    plannedFor: 'Planned for Phase {phase}',
    notYet: 'This module has not been built yet. The full plan is in ROADMAP.md.',
    capabilitiesTitle: 'Planned capabilities',
    modules: {
      agents: {
        description: 'A visual editor for characters, scenarios and rubrics, with no code.',
        capabilities: [
          'Character editor: background, personality, hidden motivation and speaking style',
          'Scenario and learning-objective editor',
          'Rubric editor with weights and a target score',
          'Test console before publishing',
        ],
      },
      knowledge: {
        description: 'Manage background documents that characters and the evaluator rely on.',
        capabilities: [
          'Upload documents to secure storage',
          'Link documents to simulations',
          'Retrieve relevant passages during a conversation',
        ],
      },
      workshops: {
        description: 'Run simulations for groups of learners at the same time.',
        capabilities: [
          'Create a workshop and enrol learners',
          'Schedule requests within provider quotas',
          'Live facilitator dashboard',
        ],
      },
      analytics: {
        description: 'A view of learner performance and progress.',
        capabilities: ['Scores by criterion and over time', 'Group comparisons', 'Report export'],
      },
      organization: {
        description:
          'Manage organisations, users and roles, with full client separation at database level.',
        capabilities: [
          'User sign-in',
          'Roles: administrator, instructional designer, facilitator, learner',
          'Data separation between organisations',
        ],
      },
    },
  },
  notFound: {
    title: 'Page not found',
    body: 'The address may be wrong, or the page may have been removed.',
    home: 'Back to dashboard',
  },
  routeError: {
    title: 'Something went wrong',
    body: 'An error occurred while loading this page.',
    reload: 'Reload',
  },
};
