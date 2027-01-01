import React, { useContext, useEffect, useState } from 'react';
import type { User } from './lib/workspaceAuth';
import { getDefaultNearingDeadlinePortfolio } from '../shared/ledger';
import type { AppDatabase, KnowledgeDoc } from '../shared/types';
import {
  addKnowledgeDocument,
  createBillInPortfolio,
  createPortfolio,
  fetchWorkspaceState,
  generateNextPortfolioCycle,
  reviewSubmission,
  sendPortfolioMessage,
  syncBillToGoogleCalendar,
  triggerDailyCron,
  triggerManualNudge,
  updateBillSettings,
  updatePortfolioSettings,
} from './lib/api';
import {
  initWorkspaceAuth,
  signInWithGoogleWorkspace,
  disconnectGmail,
} from './lib/workspaceAuth';
import { ChatPanel } from './components/ChatPanel';
import { ConnectorsPanel } from './components/ConnectorsPanel';
import { CreateBillModal } from './components/CreateBillModal';
import { CreatePortfolioModal } from './components/CreatePortfolioModal';
import { DocumentsPanel } from './components/DocumentsPanel';
import type { EditPortfolioPayload } from './components/EditPortfolioModal';
import { LedgerPanel } from './components/LedgerPanel';
import { PortfoliosPanel } from './components/PortfoliosPanel';
import { ReferralRegisterModal } from './components/ReferralRegisterModal';
import { Sidebar } from './components/Sidebar';
import { ProfileContext } from './lib/workspaceAuth';
import { Participants } from './components/Household';
import { AutoRefresh } from './components/AutoRefresh';
import { TopBar, type ActiveTab } from './components/TopBar';

export default function App() {
  const [db, setDb] = useState<AppDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activePortfolioId, setActivePortfolioId] = useState<string>('');
  const [actingSiblingId, setActingSiblingId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    const tab = window.location.hash.slice(1).split('/')[0];
    return (['portfolios', 'chat', 'ledger', 'documents', 'connectors'].includes(tab!) ? tab : 'portfolios') as ActiveTab;
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [newPortfolioOpen, setNewPortfolioOpen] = useState(false);
  const [newBillOpen, setNewBillOpen] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [registerPrefill, setRegisterPrefill] = useState<{
    code?: string;
    email?: string;
  }>({});
  const [registerBanner, setRegisterBanner] = useState<string | null>(null);

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [workspaceConnected, setWorkspaceConnected] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('invite')?.trim();
    const inviteEmail = params.get('email')?.trim();
    if (inviteCode) {
      setRegisterPrefill({
        code: inviteCode,
        email: inviteEmail || undefined,
      });
      setRegisterModalOpen(true);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const unsub = initWorkspaceAuth(
      (user, token) => {
        setGoogleUser(user);
        setWorkspaceConnected(Boolean(token));
      },
      () => {
        setGoogleUser(null);
        setWorkspaceConnected(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    let mounted = true;
    fetchWorkspaceState()
      .then((state) => {
        if (!mounted) return;
        setDb(state);
        const saved = window.location.hash.split('/')[1];
        const defaultPort =
          state.portfolios.find((p) => p.id === saved) ??
          getDefaultNearingDeadlinePortfolio(state.portfolios) ??
          state.portfolios[0] ??
          null;
        if (defaultPort) {
          setActivePortfolioId(defaultPort.id);
          setActingSiblingId(defaultPort.creatorId);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load HatingKapatid data.'
        );
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const activePortfolio =
    db?.portfolios.find((p) => p.id === activePortfolioId) ??
    (db ? getDefaultNearingDeadlinePortfolio(db.portfolios) : null) ??
    db?.portfolios[0] ??
    null;

  // Keep the tab and portfolio in the URL so a browser refresh returns here.
  useEffect(() => {
    if (!activePortfolio) return;
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#${activeTab}/${activePortfolio.id}`);
  }, [activeTab, activePortfolio?.id]);

  // Keep actingSiblingId valid when switching portfolios
  useEffect(() => {
    if (!activePortfolio) return;
    const exists = activePortfolio.members.some((m) => m.id === actingSiblingId);
    if (!exists) {
      setActingSiblingId(activePortfolio.creatorId);
    }
  }, [activePortfolio, actingSiblingId]);

  // You act as yourself unless the server allows switching.
  const profile = useContext(ProfileContext);
  const actingId = profile?.memberId ?? actingSiblingId;
  const actingSibling =
    activePortfolio?.members.find((m) => m.id === actingId) ??
    (activePortfolio && profile
      ? { ...activePortfolio.members[0]!, id: profile.memberId, name: profile.name, nickname: profile.name, role: 'member' as const }
      : null);

  const pendingReviewCount =
    db && activePortfolio
      ? db.submissions.filter(
          (s) =>
            s.portfolioId === activePortfolio.id &&
            (s.status === 'PENDING_APPROVAL' || s.status === 'FLAGGED')
        ).length
      : 0;

  const handleSelectPortfolio = (id: string) => {
    setActivePortfolioId(id);
  };

  // Top-bar "New Bill" button enforces portfolio-page-only bill creation:
  // routes to Portfolios tab focused on the active Portfolio page and opens CreateBillModal there.
  const handleOpenNewBill = () => {
    if (!activePortfolio) {
      setNewPortfolioOpen(true);
      return;
    }
    if (activePortfolio.retired) {
      setActiveTab('portfolios');
      return;
    }
    setActiveTab('portfolios');
    setActingSiblingId(activePortfolio.creatorId);
    setNewBillOpen(true);
  };

  const handleCreatePortfolio = async (
    payload: Parameters<typeof createPortfolio>[0]
  ) => {
    const res = await createPortfolio(payload);
    setDb(res.db);
    setActivePortfolioId(res.portfolio.id);
    setActingSiblingId(res.portfolio.creatorId);
    setActiveTab('portfolios');
  };

  const handleCreateBill = async (
    payload: Omit<Parameters<typeof createBillInPortfolio>[1], 'actingSiblingId'>
  ) => {
    if (!activePortfolio) return undefined;
    const res = await createBillInPortfolio(activePortfolio.id, {
      actingSiblingId: activePortfolio.creatorId,
      ...payload,
    });
    setDb(res.db);
    return res.bill;
  };

  const handleToggleBillReminders = async (billId: string, enabled: boolean) => {
    if (!actingSibling) return;
    const res = await updateBillSettings(billId, {
      actingSiblingId: actingSibling.id,
      dailyRemindersEnabled: enabled,
    });
    setDb(res.db);
  };

  const handleSendMessage = async (payload: {
    text: string;
    imageBase64?: string;
  }) => {
    if (!activePortfolio || !actingSibling) return;
    setSendingChat(true);
    try {
      const res = await sendPortfolioMessage(activePortfolio.id, {
        senderId: actingSibling.id,
        text: payload.text,
        imageBase64: payload.imageBase64,
      });
      setDb(res.db);
    } finally {
      setSendingChat(false);
    }
  };

  const handleReviewSubmission = async (
    submissionId: string,
    payload: {
      action: 'approve' | 'edit_approve' | 'reject';
      approvedAmount?: number;
      referenceNumber?: string;
      billId?: string;
      rejectionReason?: string;
    }
  ) => {
    if (!actingSibling) return;
    const res = await reviewSubmission(submissionId, {
      actingSiblingId: actingSibling.id,
      ...payload,
    });
    setDb(res.db);
  };

  const handleManualNudge = async (sendEmails: boolean) => {
    if (!activePortfolio || !actingSibling) return;
    const res = await triggerManualNudge(activePortfolio.id, {
      actingSiblingId: actingSibling.id,
      sendEmails,
    });
    setDb(res.db);
  };

  const handleToggleDailyReminders = async (enabled: boolean) => {
    if (!activePortfolio || !actingSibling) return;
    const res = await updatePortfolioSettings(activePortfolio.id, {
      actingSiblingId: actingSibling.id,
      dailyRemindersEnabled: enabled,
    });
    setDb(res.db);
  };

  const handleRetirePortfolio = async (portfolioId: string) => {
    if (!actingSibling) return;
    const res = await updatePortfolioSettings(portfolioId, {
      actingSiblingId: actingSibling.id,
      retired: true,
    });
    setDb(res.db);
    const nextActive = getDefaultNearingDeadlinePortfolio(res.db.portfolios);
    if (nextActive) {
      setActivePortfolioId(nextActive.id);
      setActingSiblingId(nextActive.creatorId);
    }
  };

  const handleEditPortfolio = async (
    portfolioId: string,
    payload: EditPortfolioPayload
  ) => {
    if (!actingSibling) return;
    const res = await updatePortfolioSettings(portfolioId, {
      actingSiblingId: actingSibling.id,
      ...payload,
    });
    setDb(res.db);
  };

  const handleGenerateNextCycle = async (portfolioId: string) => {
    if (!actingSibling) {
      throw new Error('No active household member selected.');
    }
    const res = await generateNextPortfolioCycle(portfolioId, actingSibling.id);
    setDb(res.db);
    setActivePortfolioId(res.portfolio.id);
    setActingSiblingId(res.portfolio.creatorId);
    setActiveTab('portfolios');
    return {
      portfolio: res.portfolio,
      autoRetiredPrevious: res.autoRetiredPrevious,
    };
  };

  const handleAddSibling = async (member: {
    name: string;
    nickname: string;
    email: string;
    customShareAmount?: number;
  }) => {
    if (!activePortfolio || !actingSibling) return;
    const res = await updatePortfolioSettings(activePortfolio.id, {
      actingSiblingId: actingSibling.id,
      addMember: member,
    });
    setDb(res.db);
  };

  const handleAddDocument = async (payload: {
    title: string;
    docType: KnowledgeDoc['docType'];
    billId?: string;
    content: string;
    fileName?: string;
  }) => {
    if (!activePortfolio || !actingSibling) return;
    const res = await addKnowledgeDocument(activePortfolio.id, {
      ...payload,
      uploadedBy: actingSibling.nickname,
    });
    setDb(res.db);
  };

  const handleGoogleSignIn = async () => {
    await signInWithGoogleWorkspace();
  };

  const handleGoogleSignOut = async () => {
    await disconnectGmail();
    setWorkspaceConnected(false);
  };

  const handleSyncGoogleCalendar = async (billId: string) => {
    const res = await syncBillToGoogleCalendar(billId);
    setDb(res.db);
    return res.htmlLink;
  };

  const handleRunDailyCron = async () => {
    const res = await triggerDailyCron(workspaceConnected);
    setDb(res.db);
    return res.summary;
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900">
      {!loading && (
        <AutoRefresh current={db} onData={(next) => { setDb(next); setLoadError(null); }} />
      )}
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenCreatePortfolio={() => setNewPortfolioOpen(true)}
        onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        pendingCount={pendingReviewCount}
      />

      {loading ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="w-full max-w-md space-y-3 rounded-xl border border-slate-200 bg-white p-6">
            <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      ) : loadError || !db || !activePortfolio || !actingSibling ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center">
            <h2 className="text-base font-semibold text-slate-900">
              {loadError ? 'Unable to load workspace' : 'No household portfolios yet'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {loadError || 'Create your first household portfolio to group bills together.'}
            </p>
            <button
              type="button"
              onClick={() => setNewPortfolioOpen(true)}
              className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              Create New Portfolio
            </button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <Sidebar
            portfolios={db.portfolios}
            submissions={db.submissions}
            actionLogs={db.actionLogs}
            activePortfolioId={activePortfolio.id}
            actingSiblingId={actingSibling.id}
            onSelectPortfolio={handleSelectPortfolio}
            onSelectActingSibling={setActingSiblingId}
            canSwitchMember={false}
            actingName={actingSibling.nickname}
            participants={
              <Participants
                key={`${activePortfolio.id}:${activePortfolio.members.map((m) => m.id).join()}`}
                members={activePortfolio.members}
                leadId={activePortfolio.creatorId}
                canEdit={actingSibling.id === activePortfolio.creatorId}
                onSave={async (people) => {
                  const res = await updatePortfolioSettings(activePortfolio.id, {
                    actingSiblingId: actingSibling.id,
                    members: people.map(
                      (p) => activePortfolio.members.find((m) => m.id === p.id) ??
                        { id: p.id, name: p.name, nickname: p.name, email: '', role: 'member' as const }
                    ),
                  });
                  setDb(res.db);
                }}
              />
            }
            actingRole={
              actingSibling.id === activePortfolio.creatorId
                ? 'Bill lead (creator) of this portfolio'
                : activePortfolio.members.some((m) => m.id === actingSibling.id)
                  ? 'Sibling in this portfolio'
                  : 'Not a member of this portfolio'
            }
            onOpenRegisterModal={(prefill) => {
              setRegisterPrefill(prefill ?? {});
              setRegisterModalOpen(true);
            }}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
          />

          <main className="min-w-0 flex-1 overflow-hidden bg-slate-50">
            {registerBanner && (
              <div
                role="status"
                className="mx-5 mt-4 flex items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-xs font-medium text-green-800 lg:mx-8"
              >
                <span>{registerBanner}</span>
                <button
                  type="button"
                  onClick={() => setRegisterBanner(null)}
                  className="text-green-900 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {activeTab === 'portfolios' && (
              <PortfoliosPanel
                portfolios={db.portfolios}
                activePortfolio={activePortfolio}
                submissions={db.submissions}
                actionLogs={db.actionLogs}
                registeredAccounts={db.registeredAccounts ?? []}
                referralInvites={db.referralInvites ?? []}
                actingSibling={actingSibling}
                workspaceConnected={workspaceConnected}
                onDbUpdate={setDb}
                onOpenRegisterModal={(prefill) => {
                  setRegisterPrefill(prefill);
                  setRegisterModalOpen(true);
                }}
                onSelectPortfolio={handleSelectPortfolio}
                onOpenNewBillModal={handleOpenNewBill}
                onEditPortfolio={handleEditPortfolio}
                onToggleBillReminders={handleToggleBillReminders}
                onRetirePortfolio={handleRetirePortfolio}
                onGenerateNextCycle={handleGenerateNextCycle}
                onNavigateToChat={() => setActiveTab('chat')}
                onNavigateToLedger={() => setActiveTab('ledger')}
              />
            )}

            {activeTab === 'chat' && (
              <ChatPanel
                portfolio={activePortfolio}
                messages={db.messages}
                submissions={db.submissions}
                actionLogs={db.actionLogs}
                actingSibling={actingSibling}
                sending={sendingChat}
                onSendMessage={handleSendMessage}
                onNavigateToLedger={() => setActiveTab('ledger')}
                onNavigateToPortfolios={() => setActiveTab('portfolios')}
              />
            )}

            {activeTab === 'ledger' && (
              <LedgerPanel
                portfolio={activePortfolio}
                submissions={db.submissions}
                actionLogs={db.actionLogs}
                registeredAccounts={db.registeredAccounts ?? []}
                referralInvites={db.referralInvites ?? []}
                actingSibling={actingSibling}
                workspaceConnected={workspaceConnected}
                onDbUpdate={setDb}
                onOpenRegisterModal={(prefill) => {
                  setRegisterPrefill(prefill);
                  setRegisterModalOpen(true);
                }}
                onReviewSubmission={handleReviewSubmission}
                onManualNudge={handleManualNudge}
                onToggleDailyReminders={handleToggleDailyReminders}
                onAddSibling={handleAddSibling}
                onCreateBill={handleCreateBill}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentsPanel
                portfolio={activePortfolio}
                documents={db.knowledgeDocs}
                actingSibling={actingSibling}
                workspaceConnected={workspaceConnected}
                onAddDocument={handleAddDocument}
              />
            )}

            {activeTab === 'connectors' && (
              <ConnectorsPanel
                portfolio={activePortfolio}
                actionLogs={db.actionLogs}
                lastCronRunAt={db.lastCronRunAt}
                googleUser={googleUser}
                workspaceConnected={workspaceConnected}
                onGoogleSignIn={handleGoogleSignIn}
                onGoogleSignOut={handleGoogleSignOut}
                onSyncGoogleCalendar={handleSyncGoogleCalendar}
                onRunDailyCron={handleRunDailyCron}
              />
            )}
          </main>
        </div>
      )}

      <CreatePortfolioModal
        open={newPortfolioOpen}
        onClose={() => setNewPortfolioOpen(false)}
        onCreate={handleCreatePortfolio}
      />

      <CreateBillModal
        open={newBillOpen && activeTab === 'portfolios'}
        portfolio={activePortfolio}
        onClose={() => setNewBillOpen(false)}
        onCreate={handleCreateBill}
      />

      <ReferralRegisterModal
        open={registerModalOpen}
        initialCode={registerPrefill.code}
        initialEmail={registerPrefill.email}
        onClose={() => setRegisterModalOpen(false)}
        onRegistered={(nextDb, msg) => {
          setDb(nextDb);
          setRegisterBanner(msg);
        }}
      />
    </div>
  );
}
