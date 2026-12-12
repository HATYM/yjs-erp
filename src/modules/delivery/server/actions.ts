"use server";
import { z } from "zod";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { contactSchema, createNoteSchema, deleteContactsSchema, deleteProductsSchema, noteIdSchema, productSchema, senderIdSchema, senderSchema, updateContactSchema, updateNoteSchema, updateProductSchema, updateSenderSchema, uploadProductsSchema } from "../schema";
import { searchAddress } from "./address";
import { searchContacts, searchProducts } from "./queries";
import { addContact, addProduct, addSender, createNote, deleteContacts, deleteNote, deleteProducts, deleteSender, readNoteLines, updateContact, updateNote, updateProduct, updateSender, uploadContacts, uploadProducts } from "./services";

const query = z.object({ q: z.string().max(200).default("") });

const create = authorizedAction("delivery.write", createNoteSchema, (i, ctx) => createNote(getDb(), i, ctx));
const update = authorizedAction("delivery.write", updateNoteSchema, (i, ctx) => updateNote(getDb(), i, ctx));
const remove = authorizedAction("delivery.delete", noteIdSchema, async (i, ctx) => { await deleteNote(getDb(), i.id, ctx); return null; });
const contacts = authorizedAction("delivery.write", query, (i) => searchContacts(getDb(), i.q, i.q ? 30 : 200));
const products = authorizedAction("delivery.write", query, (i) => searchProducts(getDb(), i.q));
const addP = authorizedAction("product.manage", productSchema, async (i, ctx) => { await addProduct(getDb(), i, ctx); return null; });
const updateP = authorizedAction("product.manage", updateProductSchema, async (i, ctx) => { await updateProduct(getDb(), i, ctx); return null; });
const deleteP = authorizedAction("product.manage", deleteProductsSchema, (i, ctx) => deleteProducts(getDb(), i.ids, ctx));
const uploadP = authorizedAction("product.manage", uploadProductsSchema, (i, ctx) => uploadProducts(getDb(), new Uint8Array(Buffer.from(i.file, "base64")), i.name, ctx));

const lines = authorizedAction("delivery.write", uploadProductsSchema, (i) => readNoteLines(getDb(), new Uint8Array(Buffer.from(i.file, "base64"))));
export async function readNoteLinesAction(raw: unknown) { return lines(raw); }

export async function createNoteAction(raw: unknown) { return create(raw); }
export async function updateNoteAction(raw: unknown) { return update(raw); }
export async function deleteNoteAction(raw: unknown) { return remove(raw); }
export async function searchContactsAction(raw: unknown) { return contacts(raw); }
export async function searchProductsAction(raw: unknown) { return products(raw); }
export async function addProductAction(raw: unknown) { return addP(raw); }
export async function updateProductAction(raw: unknown) { return updateP(raw); }
export async function deleteProductsAction(raw: unknown) { return deleteP(raw); }
export async function uploadProductsAction(raw: unknown) { return uploadP(raw); }

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));
const addC = authorizedAction("contact.manage", contactSchema, async (i, ctx) => { await addContact(getDb(), i, ctx); return null; });
const updateC = authorizedAction("contact.manage", updateContactSchema, async (i, ctx) => { await updateContact(getDb(), i, ctx); return null; });
const deleteC = authorizedAction("delivery.delete", deleteContactsSchema, (i, ctx) => deleteContacts(getDb(), i.ids, ctx));
const uploadC = authorizedAction("contact.manage", uploadProductsSchema, (i, ctx) => uploadContacts(getDb(), bytes(i.file), i.name, ctx));
const addS = authorizedAction("contact.manage", senderSchema, async (i, ctx) => { await addSender(getDb(), i, ctx); return null; });
const updateS = authorizedAction("contact.manage", updateSenderSchema, async (i, ctx) => { await updateSender(getDb(), i, ctx); return null; });
const deleteS = authorizedAction("delivery.delete", senderIdSchema, async (i, ctx) => { await deleteSender(getDb(), i.id, ctx); return null; });

export async function addContactAction(raw: unknown) { return addC(raw); }
export async function updateContactAction(raw: unknown) { return updateC(raw); }
export async function deleteContactsAction(raw: unknown) { return deleteC(raw); }
export async function uploadContactsAction(raw: unknown) { return uploadC(raw); }
export async function addSenderAction(raw: unknown) { return addS(raw); }
export async function updateSenderAction(raw: unknown) { return updateS(raw); }
export async function deleteSenderAction(raw: unknown) { return deleteS(raw); }

const addressQuery = z.object({ q: z.string().max(200), page: z.number().int().min(1).max(100).default(1) });
const address = authorizedAction("delivery.write", addressQuery, (i) => searchAddress(i.q, i.page));
export async function searchAddressAction(raw: unknown) { return address(raw); }
