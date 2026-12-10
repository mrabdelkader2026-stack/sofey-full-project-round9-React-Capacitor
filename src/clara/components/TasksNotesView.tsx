// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { WorkStudio } from './WorkStudio';
import { speakOnDevice } from '../lib/deviceSpeech';
import { Bell, CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import {
  ActivityEntry,
  FitnessGoals,
  ItemCategory,
  NoteItem,
  TaskItem,
  TaskPriority,
} from '../types';
import { FitnessWatchView } from './FitnessWatchView';

interface TasksNotesViewProps {
  tasks: TaskItem[];
  notes: NoteItem[];
  fitnessEntries: ActivityEntry[];
  fitnessGoals: FitnessGoals;
  initialSection?: 'tasks' | 'reminders' | 'notes' | 'fitness';
  onAddTask: (task: Omit<TaskItem, 'id' | 'createdAt' | 'completed'>) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onAddNote: (note: Omit<NoteItem, 'id' | 'updatedAt'>) => void;
  onDeleteNote: (id: string) => void;
  onAddFitnessEntry: (entry: Omit<ActivityEntry, 'id' | 'createdAt'>) => void;
  onImportFitnessEntries: (entries: Array<Omit<ActivityEntry, 'id' | 'createdAt'>>) => void;
  onDeleteFitnessEntry: (id: string) => void;
  onSyncBridge: () => Promise<number>;
}

const CATEGORIES: ItemCategory[] = ['Work', 'Personal', 'Health', 'Home'];

export const TasksNotesView: React.FC<TasksNotesViewProps> = ({
  tasks,
  notes,
  fitnessEntries,
  fitnessGoals,
  initialSection = 'tasks',
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onAddNote,
  onDeleteNote,
  onAddFitnessEntry,
  onImportFitnessEntries,
  onDeleteFitnessEntry,
  onSyncBridge,
}) => {
  const [section, setSection] = useState<'tasks' | 'reminders' | 'notes' | 'fitness'>(
    initialSection
  );
  const [categoryFilter, setCategoryFilter] = useState<'All' | ItemCategory>('All');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Task form state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<ItemCategory>('Personal');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskDueTime, setTaskDueTime] = useState('');
  const [isReminder, setIsReminder] = useState(false);

  // Note form state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteCategory, setNoteCategory] = useState<ItemCategory>('Personal');

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    onAddTask({
      title: taskTitle.trim(),
      category: taskCategory,
      priority: taskPriority,
      dueDate: taskDueDate,
      dueTime: taskDueTime,
      isReminder: section === 'reminders' ? true : isReminder,
    });
    setTaskTitle('');
    setTaskDueDate('');
    setTaskDueTime('');
    setIsReminder(false);
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) return;
    onAddNote({
      title: noteTitle.trim(),
      content: noteContent.trim(),
      category: noteCategory,
    });
    setNoteTitle('');
    setNoteContent('');
  };

  const filteredTasks = tasks.filter((t) => {
    if (section === 'reminders' && !t.isReminder) return false;
    if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    return true;
  });

  const filteredNotes = notes.filter((n) =>
    categoryFilter === 'All' ? true : n.category === categoryFilter
  );

  const openCount = tasks.filter((t) => !t.completed).length;

  return (
    <div className="space-y-6">
      <WorkStudio
        onAddTasks={(titles) =>
          titles.forEach((title) => onAddTask({ title, category: 'Work', priority: 'medium', dueDate: '', dueTime: '', isReminder: false }))
        }
        onSaveNote={(title, content) => onAddNote({ title, content, category: 'Work' })}
        onSpeak={(text) => void speakOnDevice(text).catch(() => undefined)}
      />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Daily Tasks, Notes &amp; Fitness
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">{openCount}</span> open tasks ·{' '}
            <span className="font-mono tabular-nums">{notes.length}</span> saved notes ·{' '}
            <span className="font-mono tabular-nums">{fitnessEntries.length}</span> activity logs
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
          {(
            [
              { id: 'tasks', label: 'All Tasks' },
              { id: 'reminders', label: 'Reminders' },
              { id: 'notes', label: 'Notes' },
              { id: 'fitness', label: 'Fitness & Watch' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                section === tab.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <span
            className="min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 text-slate-400 dark:text-slate-500"
            aria-label="Approvals, coming soon"
          >
            Approvals
            <span className="text-[9px] font-bold tracking-wide uppercase rounded bg-amber-400 text-[#2a1707] px-1 py-0.5">Soon</span>
          </span>
        </div>
      </div>
      <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
        <span>Watch sync</span>
        <span className="text-[9px] font-bold tracking-wide uppercase rounded bg-amber-400 text-[#2a1707] px-1.5 py-0.5">Coming soon</span>
      </div>

      {/* Filters */}
      {section !== 'fitness' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(['All', ...CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {section !== 'notes' && (
            <div className="flex items-center gap-1.5">
              {(['all', 'high', 'medium', 'low'] as const).map((prio) => (
                <button
                  key={prio}
                  type="button"
                  onClick={() => setPriorityFilter(prio)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    priorityFilter === prio
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {prio === 'all' ? 'Any Priority' : prio}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'fitness' ? (
        <FitnessWatchView
          entries={fitnessEntries}
          goals={fitnessGoals}
          onAddEntry={onAddFitnessEntry}
          onImportEntries={onImportFitnessEntries}
          onDeleteEntry={onDeleteFitnessEntry}
          onSyncBridge={onSyncBridge}
        />
      ) : section === 'notes' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form
            onSubmit={handleNoteSubmit}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
          >
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              New Note
            </h2>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Note title"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <textarea
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder="Write your note..."
              rows={4}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex items-center justify-between gap-3">
              <select
                value={noteCategory}
                onChange={(e) => setNoteCategory(e.target.value as ItemCategory)}
                aria-label="Note category"
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Save Note</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {filteredNotes.length === 0 ? (
              <div className="sm:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No notes match this category yet.
              </div>
            ) : (
              filteredNotes.map((note) => (
                <article
                  key={note.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {note.title}
                      </h3>
                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.id)}
                        aria-label={`Delete ${note.title}`}
                        className="min-h-[40px] min-w-[40px] -mr-2 -mt-2 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {note.content}
                    </p>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {note.category} · Updated{' '}
                    <span className="font-mono tabular-nums">
                      {new Date(note.updatedAt).toLocaleDateString()}
                    </span>
                  </p>
                </article>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Add Task / Reminder Form */}
          <form
            onSubmit={handleTaskSubmit}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
          >
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder={
                section === 'reminders' ? 'Add a new reminder...' : 'Add a task or deadline...'
              }
              className="md:col-span-5 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <select
              value={taskCategory}
              onChange={(e) => setTaskCategory(e.target.value as ItemCategory)}
              aria-label="Task category"
              className="md:col-span-2 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              aria-label="Task priority"
              className="md:col-span-2 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="high">High priority</option>
              <option value="medium">Medium priority</option>
              <option value="low">Low priority</option>
            </select>
            <input
              type="date"
              value={taskDueDate}
              onChange={(e) => setTaskDueDate(e.target.value)}
              aria-label="Due date"
              className="md:col-span-2 min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="md:col-span-1 min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center justify-center whitespace-nowrap shrink-0"
              aria-label="Add task"
            >
              <Plus className="w-5 h-5" />
            </button>

            <div className="md:col-span-12 flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600 dark:text-slate-400">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={section === 'reminders' ? true : isReminder}
                  disabled={section === 'reminders'}
                  onChange={(e) => setIsReminder(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Treat as timed reminder</span>
              </label>
              <div className="inline-flex items-center gap-2">
                <span>Time:</span>
                <input
                  type="time"
                  value={taskDueTime}
                  onChange={(e) => setTaskDueTime(e.target.value)}
                  className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </form>

          {/* Task List */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTasks.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No tasks match your current filter.
              </div>
            ) : (
              filteredTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="flex items-start gap-3 text-left min-w-0 flex-1 min-h-[44px] py-1"
                  >
                    {task.completed ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-medium ${
                          task.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                        <span>{task.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{task.priority} priority</span>
                        {task.dueDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {task.dueDate}
                              {task.dueTime ? ` ${task.dueTime}` : ''}
                            </span>
                          </>
                        )}
                        {task.isReminder && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
                              <Bell className="w-3 h-3" />
                              Reminder
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteTask(task.id)}
                    aria-label={`Delete ${task.title}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
